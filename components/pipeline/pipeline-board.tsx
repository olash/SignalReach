'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { DragDropContext, Draggable, Droppable, type DropResult } from '@hello-pangea/dnd';
import { ExternalLink, StickyNote } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/app/page-header';
import { PlatformIcon } from '@/components/platform-icon';
import { ScoreBadge } from '@/components/score';
import { buttonClass } from '@/components/ui/button';
import { setSignalStatus } from '@/lib/actions/signals';
import type { Platform } from '@/lib/platforms';
import { cn, timeAgo } from '@/lib/utils';

export interface PipelineCard {
  id: string;
  platform: Platform;
  title: string | null;
  content: string;
  url: string | null;
  score: number | null;
  status: Stage;
  author_handle: string | null;
  community: string | null;
  posted_at: string | null;
  replied_at: string | null;
  updated_at: string;
  notes: string | null;
}

type Stage = 'saved' | 'replied' | 'conversation' | 'won' | 'lost';

const STAGES: { id: Stage; label: string; hint: string; dot: string }[] = [
  { id: 'saved', label: 'Saved', hint: 'Worth replying to', dot: 'bg-faint' },
  { id: 'replied', label: 'Replied', hint: 'You commented or DMed', dot: 'bg-accent' },
  { id: 'conversation', label: 'In conversation', hint: 'They replied back', dot: 'bg-warm' },
  { id: 'won', label: 'Won', hint: 'Became a client or customer', dot: 'bg-hot' },
  { id: 'lost', label: 'Lost', hint: 'Went cold or said no', dot: 'bg-danger' },
];

export function PipelineBoard({ workspaceId, cards }: { workspaceId: string; cards: PipelineCard[] }) {
  const [items, setItems] = useState(cards);
  const [prevCards, setPrevCards] = useState(cards);
  if (cards !== prevCards) {
    setPrevCards(cards);
    setItems(cards);
  }
  const columns = useMemo(() => {
    const map = Object.fromEntries(STAGES.map((s) => [s.id, [] as PipelineCard[]])) as Record<Stage, PipelineCard[]>;
    for (const c of items) map[c.status]?.push(c);
    return map;
  }, [items]);

  async function onDragEnd(result: DropResult) {
    const { destination, draggableId } = result;
    if (!destination) return;
    const to = destination.droppableId as Stage;
    const card = items.find((c) => c.id === draggableId);
    if (!card || card.status === to) return;
    const prev = items;
    const moved = { ...card, status: to };
    const rest = items.filter((c) => c.id !== draggableId);
    // Insert at the drop position within the target column.
    const target = rest.filter((c) => c.status === to);
    const anchor = target[destination.index];
    const at = anchor ? rest.indexOf(anchor) : rest.length;
    setItems([...rest.slice(0, at), moved, ...rest.slice(at)]);
    const res = await setSignalStatus([draggableId], to);
    if (!res.ok) {
      setItems(prev);
      toast.error(res.error);
    } else if (to === 'won') {
      toast.success('Nice. Marked as won.');
    }
  }

  const won = columns.won.length;
  const engaged = columns.replied.length + columns.conversation.length + won + columns.lost.length;

  return (
    <div className="flex h-[calc(100vh-3rem)] flex-col lg:h-screen">
      <PageHeader
        title="Pipeline"
        description={engaged ? `${engaged} conversation${engaged === 1 ? '' : 's'} started · ${won} won` : 'Drag cards as conversations progress.'}
      />
      {items.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <p className="text-[15px] font-semibold">Your pipeline is empty</p>
          <p className="max-w-sm text-[13px] text-muted">Save signals or mark them as replied in the inbox and they&apos;ll show up here, so you can track which conversations turn into clients.</p>
          <Link href={`/app/${workspaceId}/inbox`} className={buttonClass('primary', 'sm')}>
            Go to inbox
          </Link>
        </div>
      ) : (
        <DragDropContext onDragEnd={onDragEnd}>
          <div className="scrollbar-thin flex min-h-0 flex-1 gap-3 overflow-x-auto p-4 sm:p-5">
            {STAGES.map((stage) => (
              <Droppable droppableId={stage.id} key={stage.id}>
                {(drop, snapshot) => (
                  <section
                    ref={drop.innerRef}
                    {...drop.droppableProps}
                    aria-label={stage.label}
                    data-stage={stage.id}
                    className={cn('flex w-72 shrink-0 flex-col rounded-xl border border-line bg-subtle/50 transition-colors', snapshot.isDraggingOver && 'border-accent/40 bg-accent-soft/40')}
                  >
                    <header className="flex items-center gap-2 px-3 pb-2 pt-3">
                      <span className={cn('h-2 w-2 rounded-full', stage.dot)} />
                      <h2 className="text-[13px] font-semibold">{stage.label}</h2>
                      <span className="text-2xs tabular-nums text-muted">{columns[stage.id].length}</span>
                    </header>
                    <p className="px-3 pb-2 text-2xs text-faint">{stage.hint}</p>
                    <div className="scrollbar-thin min-h-24 flex-1 space-y-2 overflow-y-auto px-2 pb-2">
                      {columns[stage.id].map((c, i) => (
                        <Draggable draggableId={c.id} index={i} key={c.id}>
                          {(drag, dragSnap) => (
                            <article
                              ref={drag.innerRef}
                              {...drag.draggableProps}
                              {...drag.dragHandleProps}
                              data-card-id={c.id}
                              className={cn('rounded-lg border border-line bg-panel p-3 shadow-xs', dragSnap.isDragging && 'rotate-1 shadow-pop')}
                            >
                              <div className="flex items-start gap-2">
                                <PlatformIcon platform={c.platform} size={16} className="mt-0.5" />
                                <Link href={`/app/${workspaceId}/inbox?view=all&s=${c.id}`} className="line-clamp-3 flex-1 text-[13px] font-medium leading-snug hover:underline">
                                  {(c.title || c.content).replace(/\s+/g, ' ')}
                                </Link>
                              </div>
                              <div className="mt-2.5 flex items-center gap-2 text-2xs text-muted">
                                <ScoreBadge score={c.score} />
                                <span className="truncate">{c.community ?? c.author_handle}</span>
                                <span className="ml-auto shrink-0">{timeAgo(c.replied_at ?? c.updated_at)}</span>
                                {c.notes && <StickyNote className="h-3 w-3 shrink-0" aria-label="Has notes" />}
                                {c.url && (
                                  <a href={c.url} target="_blank" rel="noopener noreferrer" className="shrink-0 hover:text-ink" aria-label="Open original post" onClick={(e) => e.stopPropagation()}>
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                )}
                              </div>
                            </article>
                          )}
                        </Draggable>
                      ))}
                      {drop.placeholder}
                    </div>
                  </section>
                )}
              </Droppable>
            ))}
          </div>
        </DragDropContext>
      )}
    </div>
  );
}
