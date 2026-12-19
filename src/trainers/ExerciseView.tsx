import type { Kanji } from '../data/types'
import type { Exercise } from '../learning/exercises'
import type { Outcome } from '../learning/srs'
import { Assemble } from './Assemble'
import { AssembleWord } from './AssembleWord'
import { GapFill } from './GapFill'
import { LookAlike } from './LookAlike'
import { StrokeComplete } from './StrokeComplete'

interface Props {
  exercise: Exercise
  kanji: Kanji
  onDone: (o: Outcome) => void
}

export function ExerciseView({ exercise, kanji, onDone }: Props) {
  switch (exercise.kind) {
    case 'gap': return <GapFill exercise={exercise} kanji={kanji} onDone={onDone} />
    case 'stroke': return <StrokeComplete exercise={exercise} kanji={kanji} onDone={onDone} />
    case 'assemble': return <Assemble exercise={exercise} kanji={kanji} onDone={onDone} />
    case 'word': return <AssembleWord exercise={exercise} kanji={kanji} onDone={onDone} />
    case 'lookalike': return <LookAlike exercise={exercise} kanji={kanji} onDone={onDone} />
  }
}
