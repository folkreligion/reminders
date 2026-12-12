"use client";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

/** Drag-and-drop list: each item gets a grip handle; dropping reports the new order of ids. */
export function SortableList<T extends { id: string }>({
  items,
  onReorder,
  render,
  as: Tag = "ul",
  className,
  grid = false,
  wholeItem = false,
}: {
  items: T[];
  onReorder: (ids: string[]) => void;
  render: (item: T, handle: React.ReactNode) => React.ReactNode;
  as?: "ul" | "div";
  className?: string;
  /** Items laid out in a grid (tiles), not a single column. */
  grid?: boolean;
  /** Drag the item itself (press and hold on a phone) instead of a grip. */
  wholeItem?: boolean;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: wholeItem ? { delay: 350, tolerance: 6 } : { delay: 120, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const ids = items.map((i) => i.id);
    onReorder(arrayMove(ids, ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id))));
  };
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={items.map((i) => i.id)} strategy={grid ? rectSortingStrategy : verticalListSortingStrategy}>
        <Tag className={className}>
          {items.map((item) => (
            <SortableItem key={item.id} id={item.id} as={Tag === "ul" ? "li" : "div"} wholeItem={wholeItem}>
              {(handle) => render(item, handle)}
            </SortableItem>
          ))}
        </Tag>
      </SortableContext>
    </DndContext>
  );
}

function SortableItem({
  id,
  as: Tag,
  children,
  wholeItem,
}: {
  id: string;
  as: "li" | "div";
  children: (handle: React.ReactNode) => React.ReactNode;
  wholeItem?: boolean;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  const handle = (
    <button
      ref={setActivatorNodeRef}
      {...attributes}
      {...listeners}
      type="button"
      aria-label="Drag to reorder"
      className="cursor-grab touch-none rounded p-1 text-neutral-300 hover:text-neutral-500 active:cursor-grabbing dark:text-neutral-600"
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" /><circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" /><circle cx="9" cy="18" r="1.6" /><circle cx="15" cy="18" r="1.6" /></svg>
    </button>
  );
  return (
    <Tag
      ref={setNodeRef}
      {...(wholeItem ? { ...attributes, ...listeners } : {})}
      style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 10 : undefined, position: "relative", opacity: isDragging ? 0.85 : 1, ...(wholeItem ? { touchAction: "manipulation" } : {}) }}
    >
      {children(handle)}
    </Tag>
  );
}
