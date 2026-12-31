<script module lang="ts">
  export interface TimePickerProps extends Record<string, unknown> {
    /** 「HH:mm」格式；缺省为非受控 */
    value?: string;
    defaultValue?: string;
    /** (next, prev) 双参数 */
    onChange?: (time: string, prev: string) => void;
    /** 分钟间隔（1 / 5 / 15 等），默认 1 */
    minuteStep?: number;
    disabled?: boolean;
    placeholder?: string;
    id?: string;
    class?: string;
  }

  const pad2 = (n: number) => String(n).padStart(2, "0");

  /** 校验并规范化「HH:mm」；非法返回 null */
  export function normalizeTime(text: string): string | null {
    const m = /^(\d{1,2}):(\d{1,2})$/.exec(text.trim());
    if (!m) return null;
    const h = Number(m[1]);
    const s = Number(m[2]);
    if (h > 23 || s > 59) return null;
    return `${pad2(h)}:${pad2(s)}`;
  }
</script>

<script lang="ts">
  /**
   * TimePicker：手输 + 自绘双列面板（时 / 分，2px 圆角、1px 边）。
   * 选中 = action 文字 + 左侧 1px 竖线；列内上下键漫游、Enter 提交手输、Esc 关闭。
   */
  import Icon from "../Icon/Icon.svelte";
  import Floating from "../Floating.svelte";
  import { useControllableState } from "../_controllable.svelte";
  import { cx } from "../../utils";

  let {
    value: valueProp,
    // svelte-ignore state_referenced_locally
    defaultValue,
    onChange,
    minuteStep = 1,
    disabled = false,
    placeholder = "HH:mm",
    id,
    class: className,
  }: TimePickerProps = $props();

  const uid = $props.id();
  const baseId = `ax-timepicker-${uid}`;

  const valueState = useControllableState<string>({
    get value() {
      return valueProp;
    },
    // svelte-ignore state_referenced_locally
    defaultValue: defaultValue ?? "",
    onChange: (next, prev) => onChange?.(next, prev),
  });
  let open = $state(false);
  // svelte-ignore state_referenced_locally
  let draft = $state(valueState.value);
  let inputEl = $state<HTMLInputElement | null>(null);
  let panelEl = $state<HTMLDivElement | null>(null);

  const hours = $derived(Array.from({ length: 24 }, (_, i) => pad2(i)));
  const minutes = $derived(Array.from({ length: Math.ceil(60 / minuteStep) }, (_, i) => pad2((i * minuteStep) % 60)));

  const hour = $derived(valueState.value.split(":")[0] ?? "00");
  const minute = $derived(valueState.value.split(":")[1] ?? "00");

  // 面板打开时把选中项滚到可视区（jsdom 无 scrollIntoView，跳过）
  $effect(() => {
    if (!open) return;
    const selected = panelEl?.querySelector<HTMLElement>("[aria-selected='true']");
    selected?.scrollIntoView?.({ block: "nearest" });
  });

  function commit(next: string) {
    valueState.set(next);
    draft = next;
  }

  function commitDraft() {
    const parsed = normalizeTime(draft);
    if (parsed) commit(parsed);
  }

  function handleInputKeyDown(event: KeyboardEvent) {
    if (event.key === "Enter") {
      event.preventDefault();
      commitDraft();
      open = false;
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      open = true;
    } else if (event.key === "Escape") {
      open = false;
    }
  }

  function pick(kind: "hour" | "minute", cell: string) {
    commit(kind === "hour" ? `${cell}:${minute}` : `${hour}:${cell}`);
  }

  // 列内上下键漫游：沿当前列循环移动
  function roving(event: KeyboardEvent, kind: "hour" | "minute") {
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    const cells = Array.from(
      (event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>(`[role='option'][data-kind='${kind}']`),
    );
    if (!cells.length) return;
    const from = cells.indexOf(document.activeElement as HTMLElement);
    const fallback = Math.max(
      cells.findIndex((cell) => cell.getAttribute("aria-selected") === "true"),
      0,
    );
    let next: number;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = cells.length - 1;
    else {
      const base = from === -1 ? fallback : from;
      next = event.key === "ArrowDown" ? base + 1 : base - 1;
      if (next < 0) next = cells.length - 1;
      else if (next > cells.length - 1) next = 0;
    }
    event.preventDefault();
    cells[next]!.focus();
  }

  function isSelectedCell(cells: string[], current: string, cell: string) {
    return cell === (cells.includes(current) ? current : null);
  }
</script>

{#snippet column(kind: "hour" | "minute", cells: string[], current: string, label: string)}
  <div class="ax-timepicker__col" role="group" aria-label={label}>
    <div class="ax-timepicker__col-title" aria-hidden="true">{label}</div>
    <div
      role="listbox"
      id={`${baseId}-${kind}`}
      aria-label={label}
      tabindex={-1}
      class="ax-timepicker__cells"
      onkeydown={(event) => roving(event, kind)}
    >
      {#each cells as cell (cell)}
        <button
          type="button"
          role="option"
          aria-selected={isSelectedCell(cells, current, cell)}
          tabindex={isSelectedCell(cells, current, cell) ? 0 : -1}
          data-kind={kind}
          class={cx("ax-timepicker__cell", { "ax-timepicker__cell--selected": isSelectedCell(cells, current, cell) })}
          onclick={() => pick(kind, cell)}
        >
          {cell}
        </button>
      {/each}
    </div>
  </div>
{/snippet}

<span class={cx("ax-timepicker", className)}>
  <input
    bind:this={inputEl}
    {id}
    type="text"
    role="combobox"
    aria-expanded={open}
    aria-controls={open ? `${baseId}-hour ${baseId}-minute` : undefined}
    aria-haspopup="listbox"
    aria-autocomplete="none"
    class="ax-timepicker__input"
    {placeholder}
    {disabled}
    value={draft}
    oninput={(event) => {
      draft = (event.currentTarget as HTMLInputElement).value;
      open = true;
    }}
    onfocus={() => (open = true)}
    onclick={() => (open = true)}
    onkeydown={handleInputKeyDown}
  />
  <Floating
    open={open}
    anchor={inputEl}
    placement="bottom-start"
    layer="dropdown"
    returnFocus={false}
    onClose={() => (open = false)}
    class="ax-timepicker__panel"
  >
    <div bind:this={panelEl} class="ax-timepicker__cols">
      {@render column("hour", hours, hour, "时")}
      {@render column("minute", minutes, minute, "分")}
    </div>
  </Floating>
  <span aria-hidden="true" class="ax-timepicker__icon">
    <Icon name="clock" size="sm" />
  </span>
</span>
