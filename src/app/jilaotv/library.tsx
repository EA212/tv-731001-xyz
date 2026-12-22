/** 机佬片库：筛选状态由 URL 驱动（client.tsx 单点管理），这里只取数与渲染。 */
'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Clapperboard, Loader2, RefreshCw } from 'lucide-react'
import { FilterBar } from '../../components/library/FilterBar'
import { FilmCard } from '../../components/library/FilmCard'
import { FilmCard as FilmCardBase } from '../../components/film-card/FilmCard'
import { FilmZoomLightbox, cloudWatchContext, type FilmZoomTarget } from '../../components/media/FilmZoomLightbox'
import { PullHint } from '../../components/PullHint'
import { fetchLibrary, libraryFilmToVodFields, type LibraryFilm, type LibraryQuery } from '../../lib/library'
import { useCardLayout } from '../../lib/prefs'
import { usePullToContinue } from '../../lib/use-pull-to-continue'
import s from '../../components/library/library.module.css'

interface Props {
  open: boolean
  query: LibraryQuery
  onClose: () => void
  onQuery: (patch: Partial<LibraryQuery>) => void
  onSelect: (film: LibraryFilm) => void
}

export default function LibraryView({ open, query, onClose, onQuery, onSelect }: Props) {
  const [films, setFilms] = useState<LibraryFilm[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [pagecount, setPagecount] = useState(0)
  const [total, setTotal] = useState(0)
  const [nonce, setNonce] = useState(0)
  const [zoom, setZoom] = useState<FilmZoomTarget | null>(null)
  const layout = useCardLayout('library')
  const abortRef = useRef<AbortController | null>(null)
  const layerRef = useRef<HTMLDivElement>(null)
  const pullHint = useRef<HTMLDivElement>(null)

  // 与首页同一个手势、相反的一头：在顶部继续下拉就退回首页
  usePullToContinue(onClose, open, pullHint, layerRef, 'start')

  const { type, year, area, pg } = query
  const firstPage = pg <= 1

  useEffect(() => {
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    const q: LibraryQuery = { type, year, area, pg }

    if (firstPage) {
      setLoading(true)
      setError('')
    } else {
      setLoadingMore(true)
    }

    fetchLibrary(q, ctrl.signal)
      .then(page => {
        if (ctrl.signal.aborted) return
        setPagecount(page.pagecount)
        setTotal(page.total)
        setFilms(prev => {
          if (firstPage) return page.list
          const seen = new Set(prev.map(film => film.name))
          return prev.concat(page.list.filter(film => !seen.has(film.name)))
        })
      })
      .catch(err => {
        if (ctrl.signal.aborted) return
        setError(err instanceof Error ? err.message : '加载失败')
      })
      .finally(() => {
        if (ctrl.signal.aborted) return
        setLoading(false)
        setLoadingMore(false)
      })
    return () => ctrl.abort()
  }, [type, year, area, pg, firstPage, nonce])

  const retry = useCallback(() => setNonce(n => n + 1), [])
  const hasMore = !loading && !error && pg < pagecount
  const loadMore = useCallback(() => onQuery({ pg: pg + 1 }), [onQuery, pg])

  return (
    <div
      className={s.layer}
      ref={layerRef}
      data-testid="library-layer"
      data-open={open}
      aria-hidden={!open}
      aria-label="机佬片库"
    >
      <div className={s.ambient} aria-hidden />

      <PullHint side="top" hintRef={pullHint} label="继续下拉，回到首页" />

      <header className={s.topbar}>
        <button type="button" className={s.back} data-testid="library-back" onClick={onClose}>
          <ArrowLeft className="w-4 h-4" />
          <span className={s.backLabel}>返回</span>
        </button>
        <span className={s.brand}><Clapperboard className="w-4 h-4" /> 机佬片库</span>
        <span className={s.count}>{total > 0 ? `共 ${total.toLocaleString()} 部` : ''}</span>
      </header>

      <main className={s.main}>
        <FilterBar
          query={query}
          onChange={patch => onQuery('type' in patch || 'year' in patch || 'area' in patch ? { ...patch, pg: 1 } : patch)}
        />

        {loading ? (
          <div className={s.grid} data-layout={layout} aria-hidden>
            {Array.from({ length: 12 }, (_, i) => (
              <FilmCardBase
                key={i}
                variant="library"
                layout={layout === 'list' ? 'landscape' : 'portrait'}
                title=""
                loading
              />
            ))}
          </div>
        ) : error ? (
          <div className={s.error} data-testid="library-error">
            <p>{/fetch|network|timeout/i.test(error) ? '网络不稳定，请稍后重试' : error}</p>
            <button type="button" className={s.retry} onClick={retry}>
              <RefreshCw className="w-4 h-4" /> 再试一次
            </button>
          </div>
        ) : films.length === 0 ? (
          <p className={s.empty}>这个筛选下暂时没有片子，换个类型或年份试试</p>
        ) : (
          <>
            <div className={s.grid} data-layout={layout} data-testid="library-grid">
              {films.map(film => (
                <FilmCard
                  key={film.name}
                  film={film}
                  onSelect={onSelect}
                  onZoom={film =>
                    setZoom({
                      src: film.pic,
                      alt: film.name,
                      name: film.name,
                      scene: 'search',
                      // 放大镜与横屏卡共用列表已取到的字段成档，不再按片名重复查接口
                      vodFields: libraryFilmToVodFields(film),
                      context: cloudWatchContext(film.name, film.pic)
                    })
                  }
                />
              ))}
            </div>
            {hasMore && (
              <div className={s.moreRow}>
                <button type="button" className={s.more} onClick={loadMore} disabled={loadingMore}>
                  {loadingMore ? <><Loader2 className="w-4 h-4 spin" /> 加载中</> : `加载更多（${pg}/${pagecount}）`}
                </button>
              </div>
            )}
          </>
        )}
      </main>

      <FilmZoomLightbox target={zoom} onClose={() => setZoom(null)} />
    </div>
  )
}
