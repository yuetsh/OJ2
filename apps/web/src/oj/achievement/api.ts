import { call } from 'utils/api'

export function getAchievements(name?: string) {
  return call('GET /achievements', { query: { username: name } })
}
