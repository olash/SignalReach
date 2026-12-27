'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { DragDropContext, Draggable, Droppable, type DropResult } from '@hello-pangea/dnd';
import { ArrowSquareOut, Kanban, NotePencil } from '@phosphor-icons/react/ssr';
import { toast } from 'sonner';
import { PageHeader } from '@/components/app/page-header';
import { MarkerNote } from '@/components/brand/scribbles';
import { EmptyState } from '@/components/ui/misc';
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

const STAGES: { id: Stage; label: string; hint: string; tint: string }[] = [
  { id: 'saved', label: 'Saved', hint: 'Worth replying to', tint: 'bg-lilac' },
  { id: 'replied', label: 'Replied', hint: 'You commented or DMed', tint: 'bg-sky' },
  { id: 'conversation', label: 'In conversation', hint: 'They replied back', tint: 'bg-peach' },
  { id: 'won', label: 'Won', hint: 'Became a client or customer', tint: 'bg-mint' },
  { id: 'lost', label: 'Lost', hint: 'Went cold or said no', tint: 'bg-ink/[0.08]' },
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
    <div className="flex h-[calc(100vh-3.5rem)] flex-col lg:h-screen">
      <PageHeader
        title="Pipeline"
        description={engaged ? `${engaged} conversation${engaged === 1 ? '' : 's'} started · ${won} won` : 'Drag cards as conversations move along.'}
        actions={
          engaged > 0 ? (
            <span className="hidden items-center gap-2 sm:inline-flex">
              <MarkerNote rotate={-3} className="text-xl">
                {won ? `${won} won so far` : 'keep going'}
              </MarkerNote>
            </span>
          ) : null
        }
      />
      {items.length === 0 ? (
        <EmptyState
          className="flex-1"
          icon={<Kanban weight="duotone" />}
          title="Your pipeline is empty"
          description="Save signals or mark them as replied in the inbox and they'll show up here, so you can see which conversations turn into clients."
          action={
            <Link href={`/app/${workspaceId}/inbox`} className={buttonClass('primary', 'sm')}>
              Go to inbox
            </Link>
          }
        />
      ) : (
        <DragDropContext onDragEnd={onDragEnd}>
          <div className="scrollbar-thin flex min-h-0 flex-1 gap-3 overflow-x-auto px-4 pb-4 sm:px-8 sm:pb-6">
            {STAGES.map((stage) => (
              <Droppable droppableId={stage.id} key={stage.id}>
                {(drop, snapshot) => (
                  <section
                    ref={drop.innerRef}
                    {...drop.droppableProps}
                    aria-label={stage.label}
                    data-stage={stage.id}
                    className={cn(
                      'flex w-[288px] shrink-0 flex-col rounded-[24px] bg-ink/[0.04] p-1.5 transition-colors',
                      snapshot.isDraggingOver && 'bg-lemon-soft ring-2 ring-ink',
                    )}
                  >
                    <header className={cn('rounded-[18px] px-3.5 py-3', stage.tint)}>
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="font-display text-[17px] font-extrabold tracking-[-0.02em]">{stage.label}</h2>
                        <span className="rounded-full bg-panel/80 px-2 py-0.5 text-xs font-bold tabular-nums">{columns[stage.id].length}</span>
                      </div>
                      <p className="mt-0.5 text-xs font-medium text-ink/70">{stage.hint}</p>
                    </header>
                    <div className="scrollbar-thin min-h-24 flex-1 space-y-2 overflow-y-auto px-0.5 pb-1 pt-2">
                      {columns[stage.id].map((c, i) => (
                        <Draggable draggableId={c.id} index={i} key={c.id}>
                          {(drag, dragSnap) => (
                            <article
                              ref={drag.innerRef}
                              {...drag.draggableProps}
                              {...drag.dragHandleProps}
                              data-card-id={c.id}
                              className={cn(
                                'rounded-[18px] bg-panel p-3.5 shadow-card ring-1 ring-ink/[0.06] transition-shadow hover:shadow-lift',
                                dragSnap.isDragging && 'rotate-2 shadow-pop ring-ink/20',
                              )}
                            >
                              <div className="flex items-start gap-2.5">
                                <PlatformIcon platform={c.platform} size={22} className="mt-px rounded-full" />
                                <Link href={`/app/${workspaceId}/inbox?view=all&s=${c.id}`} className="line-clamp-3 flex-1 text-[14px] font-medium leading-snug underline-offset-2 hover:underline">
                                  {(c.title || c.content).replace(/\s+/g, ' ')}
                                </Link>
                              </div>
                              <div className="mt-3 flex items-center gap-2 text-xs text-muted">
                                <ScoreBadge score={c.score} />
                                <span className="truncate">{c.community ?? c.author_handle}</span>
                                <span className="ml-auto shrink-0">{timeAgo(c.replied_at ?? c.updated_at)}</span>
                                {c.notes && (
                                  <span title="Has notes" className="shrink-0">
                                    <NotePencil className="h-3.5 w-3.5" weight="bold" aria-hidden />
                                    <span className="sr-only">Has notes</span>
                                  </span>
                                )}
                                {c.url && (
                                  <a href={c.url} target="_blank" rel="noopener noreferrer" className="shrink-0 hover:text-ink" aria-label="Open original post" onClick={(e) => e.stopPropagation()}>
                                    <ArrowSquareOut className="h-3.5 w-3.5" weight="bold" />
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
