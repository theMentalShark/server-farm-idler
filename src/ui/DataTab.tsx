import { useState } from 'preact/hooks';
import { fmtDuration, fmtMoney } from '../util/format';
import { doImport, game, makeExport, resetGame } from './store';

export function DataTab() {
  const g = game.value;
  const [out, setOut] = useState('');
  const [inp, setInp] = useState('');
  const [msg, setMsg] = useState('');
  return (
    <>
      <h2>Stats</h2>
      <p class="num">Play time {fmtDuration(g.gameTime)} · earned {fmtMoney(g.totalEarned)} · purchases {g.stats.purchases} · shutdowns {g.stats.shutdowns}</p>
      <h2>Back up your save</h2>
      <p class="dim">Copy this text somewhere safe. Browsers can clear game data.</p>
      <button class="btn" data-testid="export" onClick={async () => setOut(await makeExport())}>Export save</button>
      {out && <textarea readOnly value={out} data-testid="export-text" onFocus={(e) => (e.target as HTMLTextAreaElement).select()} />}
      <h2>Restore a save</h2>
      <textarea value={inp} placeholder="Paste a save here (starts with SFI1:)" data-testid="import-text" onInput={(e) => setInp((e.target as HTMLTextAreaElement).value)} />
      <p>
        <button class="btn" data-testid="import" disabled={!inp.trim()} onClick={async () => {
          const err = await doImport(inp);
          setMsg(err ? `Import failed: ${err} Your current save was not changed.` : 'Save restored.');
          if (!err) setInp('');
        }}>Import save</button>
      </p>
      <p role="status" data-testid="import-msg">{msg}</p>
      <h2>Reset</h2>
      <button class="btn danger" data-testid="reset" onClick={async () => {
        if (window.confirm('Delete your save and start over? Export first if unsure.')) {
          await resetGame();
          setMsg('Started a new game.');
        }
      }}>Start over</button>
    </>
  );
}
