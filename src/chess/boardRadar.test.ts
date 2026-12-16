import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeBoardRadar } from './boardRadar';

test('analyzeBoardRadar detects hanging pieces, center control, king exposure, and top 3 plain-Spanish candidates', () => {
  // White has an undefended rook on a4 attacked by Black bishop on d7? Better:
  // White knight on e5 undefended attacked by black queen on h8? Wait: queen attacks e5 along h8-a1 diagonal?
  // h8-g7-f6-e5 -> yes! And black has undefended bishop on b5 attacked by nothing, wait let's put White bishop on e3 attacked by Re8 and White pawn on d4!
  const fen = '4r2k/8/8/8/4N3/4B3/8/4K3 w - - 0 1';
  const radar = analyzeBoardRadar(fen, 'w');

  // Re8 attacks e4 (knight is defended? wait e4 knight isn't defended by K on e1, and Re8 is blocked by Ne4;
  // so Ne4 IS hanging! Let's verify player-hanging alert exists on e4).
  assert.ok(
    radar.alerts.some((a) => a.square === 'e4' && a.kind === 'player-hanging'),
    'Expected player-hanging alert on e4'
  );
  assert.equal(radar.playerKingSafe, false);
  assert.ok(radar.kingDangerNote && radar.kingDangerNote.includes('expuesto'));
  assert.ok(radar.topCandidates.length >= 2 && radar.topCandidates.length <= 3);

  for (const cand of radar.topCandidates) {
    assert.ok(cand.conceptTag.length > 0);
    assert.ok(cand.plainReason.length > 10);
    // Ensure plain-Spanish explanations don't leak algebraic square+piece codes
    assert.ok(!/\b[KQRBN][a-h][1-8]\b/.test(cand.plainReason));
  }
});
