import { CompleteView, ManifestContext, isComplete } from '../../../contract'

export const viewsOf = (context: ManifestContext | undefined): CompleteView[] => (context?.views ?? []).filter(isComplete)

// `?view=<id>` picks one of a context's views, then the one the viewer last used, then the first.
export const chooseView = (views: CompleteView[], search: string, remembered?: string): CompleteView | undefined => {
  const wanted = new URLSearchParams(search).get('view')
  return views.find((view) => view.id === wanted) ?? views.find((view) => view.id === remembered) ?? views[0]
}
