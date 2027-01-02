import { actorFavoriteId, type WatchContext } from '../watch-history'
import { personPhotoUrl, type ActorPerson } from './person'

/**
 * 演员收藏上下文：复用影片同一套收藏体系（watch-history 的 fav 标记 + 统一信封 records 同步）。
 * 与影片的差别只在：kind='actor' + personId（按人认收藏），id 用 actor:<personId>，不会与同名影片混在一起。
 */
export function actorFavoriteContext(
  item: { id: number; name: string },
  person?: ActorPerson | null
): WatchContext {
  const name = (person?.name || item.name).trim()
  const profile = person?.profile ?? ''
  return {
    id: actorFavoriteId(item.id),
    kind: 'actor',
    personId: item.id,
    name,
    pic: profile ? personPhotoUrl(profile, 'w185') : '',
    siteKey: '',
    vodId: '',
    siteName: '演员',
    episodeIndex: 0,
    episodeName: '档案'
  }
}
