// Композер того, хто підказує (Game.tsx, Duo.tsx): слово, число й задумані плитки живуть до зміни ходу. Перевірка та сама, що на сервері (clue.ts).
import { useEffect, useMemo, useState } from 'react';
import { S } from '../../shared/strings/index.ts';
import { clueError, similarOnBoard } from './clue.ts';
import type { View } from './types.ts';
import { MAX_TARGETS, clueNumber, type Num } from './ui.ts';

export function useComposer(v: View) {
  const [word, setWord] = useState('');
  const [manual, setNumber] = useState<Num | null>(null);
  const [targets, setTargets] = useState<number[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [warned, setWarned] = useState(false);   // схоже на слово поля: Enter спершу лише підсвічує попередження
  useEffect(() => {
    setWord('');
    setNumber(null);
    setTargets([]);
    setErr(null);
    setWarned(false);
  }, [v.turn]);
  const shut = useMemo(() => v.board.filter((t) => t.by === null).map((t) => t.word), [v.board]);
  const local = word.trim() ? clueError(word, shut) : null;
  const similar = word.trim() && !local ? similarOnBoard(word, shut) : null;
  const n = clueNumber(manual, targets);
  return {
    word, targets, similar, warned, n, setNumber, ready: !!word.trim() && !local && n !== null,
    type: (w: string) => { setWord(w); setErr(null); setWarned(false); },
    toggle: (i: number) => setTargets((ts) => (ts.includes(i) ? ts.filter((x) => x !== i) : ts.length < MAX_TARGETS ? [...ts, i] : ts)),
    warn: () => setWarned(true), fail: setErr,
    msg: err ? S.cnErr[err] ?? S.cnFail : local ? S.cnErr[local] : similar ? `${S.cnSimilar} ${similar.toLocaleUpperCase('uk')}` : '',
    bad: !!(err || local || (similar && warned)),
  };
}
export type Composer = ReturnType<typeof useComposer>;
