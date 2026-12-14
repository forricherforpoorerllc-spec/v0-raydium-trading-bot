import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';

describe('Volume Bot setup -> starting -> cockpit React hook order',()=>{
  const page=readFileSync(resolve(__dirname,'../../app/dashboard/volume/page.tsx'),'utf8');
  const component=page.slice(
    page.indexOf('function VolumeBotPageInner()'),
    page.indexOf('export default function VolumeBotPage'),
  );
  test('cockpit state is initialized before ANY conditional view return',()=>{
    const hook=component.indexOf('const [chartTab, setChartTab] = useState');
    const firstReturn=component.indexOf('if (bootstrapping && view === "setup")');
    expect(hook).toBeGreaterThan(0);
    expect(firstReturn).toBeGreaterThan(hook);
    expect(component.slice(firstReturn)).not.toMatch(
      /\\b(?:useState|useRef|useEffect|useCallback|useMemo)\\s*(?:<[^>]*>)?\\s*\\(/,
    );
  });
  test('202 Starting leaves original ID recoverable until the worker is ready',()=>{
    expect(component).toContain('if (d.status === "running") setUnreconciledSessionId(null)');
    expect(component).toContain('if (d?.status === "running") setUnreconciledSessionId(null)');
    expect(component).toContain('disabled={needsCustodyReview}');
    expect(component).toContain('Existing session needs custody reconciliation');
  });
});
