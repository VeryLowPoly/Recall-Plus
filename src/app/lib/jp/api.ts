import { useQuery } from '@tanstack/react-query'

import { api } from '../api'
import type { Rating } from '../../../shared/fsrs'
import type { JpCard, JpOverview, JpSource, JpSourceSummary, JpVocab } from '../../../shared/jp'
import type { JpStudyExample, JpStudyWord } from '../../../shared/jp-study'
import type { SourceKind } from './subtitles'

export const useJpOverview = () => useQuery({ queryKey: ['jp', 'overview'], queryFn: () => api<JpOverview>('/jp/overview') })
export const fetchJpVocab = () => api<JpVocab>('/jp/vocab')
export const useJpVocab = () => useQuery({ queryKey: ['jp', 'vocab'], queryFn: fetchJpVocab, staleTime: 30_000 })
export const useJpCustom = () => useQuery({ queryKey: ['jp', 'custom'], queryFn: () => api<{ items: JpCard[] }>('/jp/custom') })
export const useJpSources = () => useQuery({ queryKey: ['jp', 'sources'], queryFn: () => api<{ items: JpSourceSummary[] }>('/jp/sources') })
export const useJpSource = (id: string | undefined) =>
  useQuery({
    queryKey: ['jp', 'source', id],
    queryFn: () => api<{ source: JpSource }>(`/jp/sources/${id}`),
    enabled: Boolean(id),
  })
export const useJpDue = () =>
  useQuery({ queryKey: ['jp', 'due'], queryFn: () => api<{ items: JpCard[]; due: number }>('/jp/due?limit=40') })

export function createJpSource(input: { title: string; text: string; kind: SourceKind }) {
  return api<{ source: JpSourceSummary }>('/jp/sources', { method: 'POST', json: input })
}

export function deleteJpSource(id: string) {
  return api<{ ok: true }>(`/jp/sources/${id}`, { method: 'DELETE' })
}

export interface NewJpCard {
  lemma: string
  reading: string
  meaning: string
  pos: string[]
  word: string
  sentence: string
  sourceTitle: string
  sourceId: string
  pitch: number[]
  custom?: boolean
}

/** The card that a study word and one of its example sentences makes. */
export function jpCardInput(word: JpStudyWord, example: JpStudyExample | null, sourceTitle: string): NewJpCard {
  return {
    lemma: word.k,
    reading: word.reading,
    meaning: word.meaning,
    pos: word.pos,
    word: example?.w ?? word.k,
    sentence: example?.t ?? '',
    sourceTitle,
    sourceId: '',
    pitch: [],
  }
}

export function createJpCard(input: NewJpCard) {
  return api<{ card: JpCard; existed: boolean }>('/jp/cards', { method: 'POST', json: input })
}

export function reviewJpCard(id: string, rating: Rating) {
  return api<{ card: JpCard; intervalDays: number }>(`/jp/cards/${id}/reviews`, { method: 'POST', json: { rating } })
}

export function deleteJpCard(id: string) {
  return api<{ ok: true }>(`/jp/cards/${id}`, { method: 'DELETE' })
}

export async function uploadJpCardMedia(cardId: string, kind: 'image' | 'audio', file: File) {
  const form = new FormData()
  form.set('file', file)
  await api(`/jp/cards/${cardId}/${kind}`, { method: 'PUT', body: form })
}

export function setJpKnown(lemma: string, state: 'known' | 'ignored' | 'none') {
  return api<{ ok: true }>('/jp/known', { method: 'POST', json: { lemma, state } })
}

export const JP_EXPORT_URL = '/api/jp/export.csv'
