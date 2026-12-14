import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {NextRequest} from 'next/server';
import {GET} from '../../app/api/settings/route';
jest.mock('@/lib/auth',()=>({requireAuth:()=>null}));
jest.mock('@/lib/user',()=>({getUserId:()=> '0123456789abcdef0123456789abcdef'}));
const user='0123456789abcdef0123456789abcdef';

describe('settings API persisted-state correctness',()=>{
  let dir:string;
  const old=process.env.USER_SETTINGS_DIR;
  beforeEach(()=>{
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'settings-api-'));
    process.env.USER_SETTINGS_DIR=dir;
  });
  afterEach(()=>{
    fs.rmSync(dir,{recursive:true,force:true});
    if(old===undefined)delete process.env.USER_SETTINGS_DIR;
    else process.env.USER_SETTINGS_DIR=old;
  });
  const get=()=>GET(new NextRequest('https://example.com/api/settings'));
  test('empty settings are valid when no record exists',async()=>{
    const r=await get();
    expect(r.status).toBe(200);
    expect((await r.json()).data).toEqual({});
  });
  test('saved settings returned with no-store headers',async()=>{
    fs.writeFileSync(path.join(dir,user+'.json'),JSON.stringify({loopInterval:'8000'}));
    const r=await get();
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect((await r.json()).data.loopInterval).toBe('8000');
  });
  test('corrupt persisted record is NOT replaced by default settings',async()=>{
    const p=path.join(dir,user+'.json');
    fs.writeFileSync(p,'{not-valid-json');
    const r=await get();
    expect(r.status).toBe(503);
    const x=await r.json();
    expect(x.ok).toBe(false);
    expect(x).not.toHaveProperty('data');
    expect(x.error).not.toContain(dir);
    expect(fs.readFileSync(p,'utf8')).toBe('{not-valid-json');
  });
});
