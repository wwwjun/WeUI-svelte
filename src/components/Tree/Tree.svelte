<script module lang="ts">
  export interface TreeNode {
    key: string;
    title: string;
    disabled?: boolean;
    children?: TreeNode[];
  }

  export interface TreeProps extends Record<string, unknown> {
    data: TreeNode[];
    /** 选中节点 key（单选） */
    selectedKey?: string;
    defaultSelectedKey?: string;
    onSelect?: (key: string) => void;
    /** 勾选：父子联动，父级半选 */
    checkable?: boolean;
    checkedKeys?: string[];
    defaultCheckedKeys?: string[];
    onCheck?: (keys: string[]) => void;
    defaultExpandedKeys?: string[];
    expandedKeys?: string[];
    onExpand?: (keys: string[]) => void;
    class?: string;
  }

  interface FlatNode {
    node: TreeNode;
    depth: number;
    hasChildren: boolean;
    expanded: boolean;
  }

  /**
   * 勾选三态推导：叶子以 checked 集为准；父级「全选 = 子树叶子全勾」「半选 = 部分勾」。
   * 归一化：父级 key 出现在集合中视作其全部叶子勾选。
   */
  interface CheckStates {
    /** 叶子勾选集合（归一化后） */
    leafChecked: Set<string>;
    /** 全选父级 key 集合 */
    allChecked: Set<string>;
    /** 半选父级 key 集合 */
    half: Set<string>;
  }

  export function computeCheckStates(data: TreeNode[], raw: Set<string>): CheckStates {
    const leafChecked = new Set<string>();
    const allChecked = new Set<string>();
    const half = new Set<string>();
    const collectLeaves = (node: TreeNode, out: Set<string>) => {
      if (node.children?.length) for (const c of node.children) collectLeaves(c, out);
      else out.add(node.key);
    };
    const walk = (nodes: TreeNode[]) => {
      for (const node of nodes) {
        if (node.children?.length) {
          if (raw.has(node.key)) collectLeaves(node, leafChecked);
          else walk(node.children);
        } else if (raw.has(node.key)) {
          leafChecked.add(node.key);
        }
      }
    };
    walk(data);
    const walkStates = (nodes: TreeNode[]): { total: number; checked: number } => {
      let total = 0;
      let checkedCount = 0;
      for (const node of nodes) {
        if (node.children?.length) {
          const sub = walkStates(node.children);
          if (sub.total > 0 && sub.checked === sub.total) allChecked.add(node.key);
          else if (sub.checked > 0) half.add(node.key);
          total += sub.total;
          checkedCount += sub.checked;
        } else {
          total += 1;
          if (leafChecked.has(node.key)) checkedCount += 1;
        }
      }
      return { total, checked: checkedCount };
    };
    walkStates(data);
    return { leafChecked, allChecked, half };
  }
</script>

<script lang="ts">
  /**
   * Tree：缩进 24/层 + 16px 展开箭头；选中 / 半选 / 展开三态；层级 ≤ 4。
   * 上下键在可见节点间漫游，左右键收起/展开，Enter 选中。
   */
  import Icon from "../Icon/Icon.svelte";
  import { cx } from "../../utils";

  let {
    data,
    selectedKey: selectedProp,
    // svelte-ignore state_referenced_locally
    defaultSelectedKey,
    onSelect,
    checkable = false,
    checkedKeys: checkedProp,
    // svelte-ignore state_referenced_locally
    defaultCheckedKeys = [],
    onCheck,
    // svelte-ignore state_referenced_locally
    defaultExpandedKeys = [],
    expandedKeys: expandedProp,
    onExpand,
    class: className,
  }: TreeProps = $props();

  // svelte-ignore state_referenced_locally
  let innerSelected = $state<string | undefined>(defaultSelectedKey);
  // svelte-ignore state_referenced_locally
  let innerChecked = $state<Set<string>>(new Set(defaultCheckedKeys));
  // svelte-ignore state_referenced_locally
  let innerExpanded = $state<Set<string>>(new Set(defaultExpandedKeys));

  const selected = $derived(selectedProp !== undefined ? selectedProp : innerSelected);
  const checked = $derived(checkedProp !== undefined ? new Set(checkedProp) : innerChecked);
  const expanded = $derived(expandedProp !== undefined ? new Set(expandedProp) : innerExpanded);
  const checkStates = $derived(computeCheckStates(data, checked));
  const leafChecked = $derived(checkStates.leafChecked);
  const allChecked = $derived(checkStates.allChecked);
  const halfChecked = $derived(checkStates.half);

  function setSelected(key: string) {
    if (selectedProp === undefined) innerSelected = key;
    onSelect?.(key);
  }

  function setChecked(next: Set<string>) {
    if (checkedProp === undefined) innerChecked = new Set(next);
    onCheck?.([...next]);
  }

  function setExpanded(next: Set<string>) {
    if (expandedProp === undefined) innerExpanded = new Set(next);
    onExpand?.([...next]);
  }

  /** 深度优先展平可见节点 */
  const flat = $derived.by<FlatNode[]>(() => {
    const out: FlatNode[] = [];
    const walk = (nodes: TreeNode[], depth: number) => {
      for (const node of nodes) {
        const hasChildren = Boolean(node.children?.length);
        const nodeExpanded = hasChildren && expanded.has(node.key);
        out.push({ node, depth, hasChildren, expanded: nodeExpanded });
        if (nodeExpanded) walk(node.children!, depth + 1);
      }
    };
    walk(data, 0);
    return out;
  });

  /** 渲染行模型：展平节点 + 三态 */
  interface TreeRow extends FlatNode {
    isSelected: boolean;
    isChecked: boolean;
    isHalf: boolean;
  }
  const rows = $derived.by<TreeRow[]>(() =>
    flat.map((item) => {
      const isSelected = selected === item.node.key;
      const isChecked = checkable && (item.node.children?.length ? allChecked.has(item.node.key) : leafChecked.has(item.node.key));
      return {
        ...item,
        isSelected,
        isChecked,
        isHalf: checkable && !isChecked && halfChecked.has(item.node.key),
      };
    }),
  );

  /** 收集节点子树内全部叶子 key（勾选联动用） */
  function collectLeavesOf(node: TreeNode, out: string[]) {
    if (node.children?.length) for (const c of node.children) collectLeavesOf(c, out);
    else out.push(node.key);
  }

  /** 全量展开输出：叶子勾选集 + 全选父级，供受控消费方直接回传 */
  function emitChecked(leaves: Set<string>): Set<string> {
    const full = new Set(leaves);
    for (const key of computeCheckStates(data, leaves).allChecked) full.add(key);
    return full;
  }

  function toggleCheck(node: TreeNode) {
    if (node.disabled) return;
    const leaves = new Set(leafChecked);
    if (node.children?.length) {
      const subtreeLeaves: string[] = [];
      collectLeavesOf(node, subtreeLeaves);
      const allOn = subtreeLeaves.every((k) => leaves.has(k));
      for (const k of subtreeLeaves) {
        if (allOn) leaves.delete(k);
        else leaves.add(k);
      }
    } else if (leaves.has(node.key)) {
      leaves.delete(node.key);
    } else {
      leaves.add(node.key);
    }
    setChecked(emitChecked(leaves));
  }

  function handleKeyDown(event: KeyboardEvent) {
    const target = event.target as HTMLElement;
    if (!target.hasAttribute("data-tree-key")) return;
    const index = flat.findIndex((f) => f.node.key === target.getAttribute("data-tree-key"));
    if (index < 0) return;
    const current = flat[index]!;
    const focusBy = (i: number) => {
      const clamped = Math.max(0, Math.min(flat.length - 1, i));
      // 焦点漫游只在本棵树内进行，避免多棵树同页时跨树跳焦点
      (event.currentTarget as HTMLElement)
        .querySelector<HTMLElement>(`[data-tree-key="${flat[clamped]!.node.key}"]`)
        ?.focus();
    };
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusBy(index + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusBy(index - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      if (current.hasChildren && !current.expanded) setExpanded(new Set([...expanded, current.node.key]));
      else focusBy(index + 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      if (current.hasChildren && current.expanded) {
        setExpanded(new Set([...expanded].filter((k) => k !== current.node.key)));
      } else focusBy(index - 1);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (checkable) toggleCheck(current.node);
      else if (!current.node.disabled) setSelected(current.node.key);
    }
  }

  function rowStyle(depth: number): string {
    return `padding-left: calc(var(--tree-indent) * ${depth} + var(--space-sm))`;
  }
</script>

<ul role="tree" class={cx("ax-tree", className)} onkeydown={handleKeyDown}>
  {#each rows as item (item.node.key)}
    <li
      role="treeitem"
      aria-level={item.depth + 1}
      aria-expanded={item.hasChildren ? item.expanded : undefined}
      aria-selected={!checkable ? item.isSelected || undefined : undefined}
    >
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <div
        data-tree-key={item.node.key}
        tabindex={0}
        class={cx("ax-tree__row", {
          "ax-tree__row--selected": !checkable && item.isSelected,
          "ax-tree__row--disabled": item.node.disabled,
        })}
        style={rowStyle(item.depth)}
        onclick={() => {
          if (checkable) toggleCheck(item.node);
          else if (!item.node.disabled) setSelected(item.node.key);
        }}
      >
        <button
          type="button"
          tabindex={-1}
          aria-label={item.expanded ? `收起 ${item.node.title}` : `展开 ${item.node.title}`}
          class={cx("ax-tree__arrow", {
            "ax-tree__arrow--expanded": item.expanded,
            "ax-tree__arrow--hidden": !item.hasChildren,
          })}
          onclick={(event) => {
            event.stopPropagation();
            if (!item.hasChildren) return;
            if (item.expanded) setExpanded(new Set([...expanded].filter((k) => k !== item.node.key)));
            else setExpanded(new Set([...expanded, item.node.key]));
          }}
        >
          <Icon name="right" size="sm" />
        </button>
        {#if checkable}
          <span
            role="checkbox"
            aria-checked={item.isHalf ? "mixed" : item.isChecked}
            aria-disabled={item.node.disabled || undefined}
            aria-label={`勾选 ${item.node.title}`}
            class={cx("ax-tree__checkbox", {
              "ax-tree__checkbox--checked": item.isChecked,
              "ax-tree__checkbox--half": item.isHalf,
            })}
          ></span>
        {/if}
        <span class="ax-tree__title">{item.node.title}</span>
      </div>
    </li>
  {/each}
</ul>
