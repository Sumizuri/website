import type { Kind, Tracker } from './read'

// The numbers Mihon and Aniyomi give a tracker, its states and its scores. Sumizuri names the state and keeps every score out of 100.

interface TrackerNumbers { id: number; states: Record<string, number>; to: (score: number) => number; from: (score: number) => number }
const states = (planning: number, repeating: number) => ({ current: 1, completed: 2, paused: 3, dropped: 4, planning, repeating })
const same = (score: number) => score
const known: Record<string, TrackerNumbers> = {
  mal: { id: 1, states: states(6, 7), to: (score) => Math.round(score / 10), from: (score) => score * 10 },
  anilist: { id: 2, states: states(5, 6), to: same, from: same },
  // Kitsu has no state for reading again, and scores from 2 to 20.
  kitsu: { id: 3, states: states(5, 1), to: (score) => (score ? Math.max(2, Math.round(score / 5)) : 0), from: (score) => score * 5 },
  mangabaka: { id: 11, states: states(5, 6), to: same, from: same },
}

export const trackerKnown = (track: Tracker) => track.entry > 0 && track.name in known

export function toNumbers(track: Tracker, kind: Kind) {
  const { id, states, to } = known[track.name]
  const state = states[track.status] ?? states.planning
  // Video has numbers of its own for the states that are said in other words there.
  return { id, state: kind === 'anime' && ['current', 'planning', 'repeating'].includes(track.status) ? state + 10 : state, score: to(track.score) }
}

// The state and the score of a link in the words of Sumizuri. Both are empty for a tracker whose numbers are not known.
export function fromNumbers(name: string, state: number, score: number) {
  const numbers = known[name]
  if (!numbers) return { status: '', score: 0 }
  const plain = state > 10 ? state - 10 : state
  return {
    status: Object.entries(numbers.states).find(([, number]) => number === plain)?.[0] ?? '',
    score: Math.min(100, Math.max(0, Math.round(numbers.from(score)))),
  }
}
