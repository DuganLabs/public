import { el } from '../../lib/dom.js';
import { mountTabs } from './tabs.js';

type PipelineView = 'list' | 'kanban';

/** Keep feedback below the view controls and in the selected BaseNative panel. */
export function mountPipelineViews({
  route,
  firstView,
  list,
  kanban,
  emptyMessage,
  notice,
}: {
  route: 'leads' | 'opportunities';
  firstView: PipelineView;
  list: HTMLElement;
  kanban: HTMLElement;
  emptyMessage: string;
  notice?: HTMLElement;
}) {
  const loading = el(
    'p',
    { 'data-bn-loading': '', role: 'status', hidden: true },
    `Loading ${route}…`,
  );
  const error = el('p', { 'data-bn-error': '', role: 'alert', hidden: true });
  const empty = el('p', { 'data-bn-empty': '', hidden: true }, emptyMessage);
  const messages = notice
    ? [loading, error, notice, empty]
    : [loading, error, empty];
  const placeFeedback = (id: string): void => {
    (id === 'list' ? list : kanban).parentElement?.prepend(...messages);
  };

  const id = `${route}-view`;
  const secondView: PipelineView = firstView === 'list' ? 'kanban' : 'list';
  const tabs = mountTabs({
    id,
    active: firstView,
    tabs: [firstView, secondView].map((view) => ({
      id: view,
      label: view === 'list' ? 'List' : 'Kanban',
      testId: `${id}-${view}`,
      content: view === 'list' ? list : kanban,
    })),
    onChange: placeFeedback,
  });
  placeFeedback(firstView);

  return {
    element: tabs.element,
    dispose: tabs.dispose,
    update(hasData: boolean, isLoading: boolean, failure: Error | null): void {
      loading.hidden = !isLoading || hasData;
      error.hidden = failure === null;
      if (failure)
        error.textContent = `Could not load ${route}: ${failure.message}`;
      empty.hidden = isLoading || failure !== null || hasData;
      list.hidden = !hasData;
      kanban.hidden = !hasData;
    },
  };
}
