import { useEffect, useRef, useState } from "react";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  DragOverlay,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  GripVertical,
  ArrowUp,
  ArrowDown,
  X,
  Film,
  Loader2,
  Repeat,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, errorMessage, type MediaItem } from "@/lib/api";
import { duration, queueOffsets } from "@/lib/format";
import { moveEntry, repeatDescription } from "@/lib/rundown";
import { useStudio } from "@/lib/store";
import { studioCls } from "@/lib/studio-ui";
type Entry = { uid: string; item: MediaItem };
function entries(items: MediaItem[]): Entry[] {
  const counts = new Map<number, number>();
  return items.map((item) => {
    const n = counts.get(item.id) ?? 0;
    counts.set(item.id, n + 1);
    return { uid: `${item.id}:${n}`, item };
  });
}
export default function Rundown({
  items,
  disabled,
  loopQueue,
  onToggleRepeat,
}: {
  items: MediaItem[];
  disabled: boolean;
  loopQueue?: boolean;
  onToggleRepeat?: () => Promise<void> | void;
}) {
  const [order, setOrder] = useState(() => entries(items));
  const [dragged, setDragged] = useState<string | null>(null);
  const [saving, setSaving] = useState(false),
    [togglingRepeat, setTogglingRepeat] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const pending = useRef(false);
  const refresh = useStudio((s) => s.refresh);
  const status = useStudio((s) => s.status);
  const storeSettings = useStudio((s) => s.settings);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const isRepeating = loopQueue ?? storeSettings?.loopQueue ?? true;

  async function handleToggleRepeat() {
    if (disabled || togglingRepeat) return;
    setError("");
    setMessage("");
    if (onToggleRepeat) {
      setTogglingRepeat(true);
      try {
        await onToggleRepeat();
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setTogglingRepeat(false);
      }
      return;
    }
    if (!storeSettings) return;
    setTogglingRepeat(true);
    try {
      const next = !isRepeating;
      await api("/api/settings", "PUT", {
        ...storeSettings,
        loopQueue: next,
      });
      await refresh();
      setMessage(repeatDescription(next));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setTogglingRepeat(false);
    }
  }
  const currentUid =
    status?.currentMediaId == null
      ? null
      : `${status.currentMediaId}:${status.currentOccurrence ?? 0}`;
  const currentIndex = order.findIndex((e) => e.uid === currentUid);
  const active = status?.source === "queue" && status.state === "live";
  const currentOffset =
    currentIndex < 0 ? 0 : queueOffsets(order.map((e) => e.item))[currentIndex];
  const anchor =
    active && status?.currentStartedAt
      ? Date.parse(status.currentStartedAt) - currentOffset * 1000
      : now;
  useEffect(() => {
    if (!pending.current) setOrder(entries(items));
  }, [items]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  async function save(next: Entry[], focusUid?: string) {
    if (disabled || pending.current) return;
    const previous = order;
    pending.current = true;
    setSaving(true);
    setError("");
    setMessage("");
    setOrder(next);
    try {
      await api("/api/queue", "PUT", { ids: next.map((e) => e.item.id) });
      await refresh();
      setMessage("Running order saved on this computer.");
    } catch (e) {
      setOrder(previous);
      setError(errorMessage(e));
    } finally {
      pending.current = false;
      setSaving(false);
      if (focusUid)
        requestAnimationFrame(() =>
          document.getElementById(`queue-handle-${focusUid}`)?.focus(),
        );
    }
  }
  function finish({ active, over }: DragEndEvent) {
    setDragged(null);
    if (!over || active.id === over.id) return;
    void save(
      moveEntry(
        order,
        order.findIndex((e) => e.uid === active.id),
        order.findIndex((e) => e.uid === over.id),
      ),
      String(active.id),
    );
  }
  const offsets = queueOffsets(order.map((e) => e.item));
  const selected = order.find((e) => e.uid === dragged);
  const locked = disabled || saving;
  return (
    <>
      {active && currentIndex < 0 && (
        <p role="status" className={`${studioCls.programPlaying} py-2.5 px-[22px] text-xs`}>
          On air · {status.currentTitle} · {duration(status.currentElapsedSeconds ?? 0)} elapsed
        </p>
      )}
      <div className="flex items-center justify-between gap-3 flex-wrap py-3 px-[22px] text-[#939598] text-xs border-t border-[#2c2d32]">
        <span className="flex items-center gap-2 flex-1 min-w-[200px]">
          {saving ? (
            <>
              <Loader2 size={14} className="animate-spin" /> Saving order…
            </>
          ) : (
            "Drag a handle to reorder. Keyboard: Space, arrow keys, then Space. Escape cancels."
          )}
        </span>
        <button
          type="button"
          className={`inline-flex items-center gap-2 py-1.5 px-3.5 rounded-full text-xs font-medium cursor-pointer transition-all duration-150 border select-none disabled:opacity-50 disabled:cursor-not-allowed ${
            isRepeating
              ? "bg-[#ed1c24]/14 border-[#ed1c24]/40 text-[#ff6b70] hover:enabled:bg-[#ed1c24]/24"
              : "border-[#2c2d32] bg-white/[0.05] text-[#939598] hover:enabled:bg-white/[0.1] hover:enabled:text-white"
          }`}
          onClick={handleToggleRepeat}
          disabled={disabled || togglingRepeat}
          title={
            isRepeating
              ? "Repeat playlist: ON (Continuous loop). Click to play once and stop after last show."
              : "Repeat playlist: OFF (Play once). Click to repeat shows continuously."
          }
          aria-pressed={isRepeating}
        >
          {togglingRepeat ? (
            <Loader2 size={13} className="animate-spin" />
          ) : (
            <Repeat size={13} />
          )}
          <span>
            Repeat playlist: <strong>{isRepeating ? "On" : "Off"}</strong>
          </span>
          <span
            className={`size-1.5 rounded-full ${
              isRepeating
                ? "bg-current shadow-[0_0_6px_currentColor]"
                : "bg-[#64748b]"
            }`}
            aria-hidden="true"
          />
        </button>
      </div>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={({ active }) => setDragged(String(active.id))}
        onDragCancel={() => setDragged(null)}
        onDragEnd={finish}
        accessibility={{
          announcements: {
            onDragStart({ active }) {
              return `Picked up ${order.find((e) => e.uid === active.id)?.item.title}.`;
            },
            onDragOver({ over }) {
              return over
                ? `Move to position ${order.findIndex((e) => e.uid === over.id) + 1} of ${order.length}.`
                : undefined;
            },
            onDragEnd() {
              return "Dropped. Saving running order.";
            },
            onDragCancel() {
              return "Reordering cancelled.";
            },
          },
        }}
      >
        <SortableContext
          items={order.map((e) => e.uid)}
          strategy={verticalListSortingStrategy}
        >
          <div className="grid grid-cols-[minmax(0,1fr)_88px] sm:grid-cols-[55px_minmax(0,1fr)_60px_96px] md:grid-cols-[90px_minmax(0,1fr)_90px_110px] items-center gap-[11px] sm:gap-2.5 md:gap-3.5 py-[15px] px-4 md:px-[22px] text-[#939598] text-[9px] tracking-[1px] bg-[#151619] [&>span:first-child]:hidden sm:[&>span:first-child]:inline [&>span:nth-child(3)]:hidden sm:[&>span:nth-child(3)]:inline">
            <span>START</span>
            <span>PROGRAM</span>
            <span>DURATION</span>
            <span>ORDER</span>
          </div>
          <div
            role="list"
            aria-label="Playout running order"
            aria-busy={saving}
          >
            {order.map((entry, index) => (
              <SortableRow
                key={entry.uid}
                entry={entry}
                index={index}
                offset={offsets[index]}
                clock={new Date(
                  anchor + offsets[index] * 1000,
                ).toLocaleTimeString()}
                playing={active && entry.uid === currentUid}
                elapsed={status?.currentElapsedSeconds ?? 0}
                total={order.length}
                disabled={locked}
                onMove={(to) =>
                  void save(moveEntry(order, index, to), entry.uid)
                }
                onRemove={() =>
                  void save(order.filter((e) => e.uid !== entry.uid))
                }
              />
            ))}
          </div>
        </SortableContext>
        <DragOverlay>
          {selected ? (
            <div className="flex items-center gap-3.5 p-5 bg-[#18191c] border border-[#ed1c24] rounded-[10px] shadow-[0_14px_40px_rgba(0,0,0,0.53)] text-[13px] [&_strong]:flex-1 [&_strong]:min-w-0 [&_strong]:truncate">
              <GripVertical size={18} />
              <strong>{selected.item.title}</strong>
              <span>{duration(selected.item.durationSeconds)}</span>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
      <p
        className={`text-xs ${error ? studioCls.formError : "text-[#d4d4d8]"} ${
          error || message ? "py-3.5 px-[22px]" : "px-[22px]"
        }`}
        role={error ? "alert" : "status"}
      >
        {error || message}
      </p>
    </>
  );
}
function SortableRow({
  entry,
  index,
  offset,
  clock,
  playing,
  elapsed,
  total,
  disabled,
  onMove,
  onRemove,
}: {
  entry: Entry;
  index: number;
  offset: number;
  clock: string;
  playing: boolean;
  elapsed: number;
  total: number;
  disabled: boolean;
  onMove: (to: number) => void;
  onRemove: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: entry.uid, disabled });
  const { item } = entry;
  return (
    <div
      role="listitem"
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.3 : 1,
      }}
      className={`bg-[#18191c] grid grid-cols-[minmax(0,1fr)_88px] sm:grid-cols-[55px_minmax(0,1fr)_60px_96px] md:grid-cols-[90px_minmax(0,1fr)_90px_110px] items-center gap-[11px] sm:gap-2.5 md:gap-3.5 py-[18px] px-4 md:px-[22px] border-t border-[#2c2d32] text-[11px] [&>span.font-mono]:hidden sm:[&>span.font-mono]:inline ${
        playing ? studioCls.programPlaying : ""
      }`}
    >
      <span className={`${studioCls.mono} ${studioCls.muted}`} title={`Offset ${duration(offset)}`}>
        {clock}
      </span>
      <div className="flex items-center gap-2 md:gap-3 min-w-0 [&>div]:min-w-0 [&_strong]:block [&_strong]:font-medium [&_strong]:text-[11px] [&_strong]:truncate [&_small]:block [&_small]:text-[#939598] [&_small]:text-[9px] md:[&_small]:text-[10px] [&_small]:mt-[5px] [&_small]:truncate [&_small]:max-w-[260px]">
        <Button
          ref={setActivatorNodeRef}
          id={`queue-handle-${entry.uid}`}
          className="touch-none cursor-grab active:cursor-grabbing disabled:cursor-not-allowed shrink-0"
          variant="ghost"
          size="icon-sm"
          disabled={disabled}
          {...attributes}
          {...listeners}
          aria-label={`Reorder ${item.title}, position ${index + 1} of ${total}`}
        >
          <GripVertical size={17} />
        </Button>
        <span className={`hidden md:grid ${studioCls.mediaThumb}`}>
          <Film size={19} />
        </span>
        <div>
          <strong>
            {playing && <span className={studioCls.onAirLabel}>ON AIR </span>}
            {item.title}
          </strong>
          <small>
            {playing ? `${duration(elapsed)} elapsed · ` : ""}
            {item.width} × {item.height} ·{" "}
            {item.hasAudio ? "With audio" : "Silent"}
          </small>
        </div>
      </div>
      <span className={studioCls.mono}>{duration(item.durationSeconds)}</span>
      <div className="flex items-center gap-0 sm:gap-[5px] justify-end flex-wrap sm:flex-nowrap">
        <Button
          size="icon-sm"
          variant="ghost"
          disabled={disabled || index === 0}
          aria-label={`Move ${item.title} up`}
          onClick={() => onMove(index - 1)}
        >
          <ArrowUp size={15} />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          disabled={disabled || index === total - 1}
          aria-label={`Move ${item.title} down`}
          onClick={() => onMove(index + 1)}
        >
          <ArrowDown size={15} />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          disabled={disabled}
          aria-label={`Remove ${item.title} from queue`}
          onClick={onRemove}
        >
          <X size={15} />
        </Button>
      </div>
    </div>
  );
}
