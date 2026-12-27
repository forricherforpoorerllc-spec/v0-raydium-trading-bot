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
    expect((await r.json()).data.JITO_ENABLED).toBe(process.env.JITO_ENABLED==='true'?'true':'false');
  });
  test('saved settings returned with no-store headers',async()=>{
    fs.writeFileSync(path.join(dir,user+'.json'),JSON.stringify({loopInterval:'8000'}));
    const r=await get();
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect((await r.json()).data.loopInterval).toBe('8000');
  });
  test('server enabled Jito is shown to a new customer, not falsely OFF',async()=>{
    const previous=process.env.JITO_ENABLED
    try{
      process.env.JITO_ENABLED='true'
      const r=await get()
      expect((await r.json()).data.JITO_ENABLED).toBe('true')
    }finally{
      if(previous===undefined)delete process.env.JITO_ENABLED
      else process.env.JITO_ENABLED=previous
    }
  });
  test('saved customer Jito opt-out overrides server default in settings GET',async()=>{
    const previous=process.env.JITO_ENABLED
    try{
      process.env.JITO_ENABLED='true'
      fs.writeFileSync(path.join(dir,user+'.json'),JSON.stringify({JITO_ENABLED:'false'}))
      const r=await get()
      expect((await r.json()).data.JITO_ENABLED).toBe('false')
    }finally{
      if(previous===undefined)delete process.env.JITO_ENABLED
      else process.env.JITO_ENABLED=previous
    }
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
