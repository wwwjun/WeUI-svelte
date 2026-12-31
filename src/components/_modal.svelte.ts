/**
 * 模态层（Modal / Drawer 通用）：滚动锁定、焦点锁定、Esc 关闭。
 * 用法：组件里 `let panel = $state<HTMLElement>(); const layer = useModalLayer(() => open, () => panel, { onClose })`，
 * 面板 `bind:this={panel}` 且 `onkeydown={layer.keydown}`，使嵌套在内层的弹层优先处理 Esc。
 * 面板常经由 Portal 渲染、比组件初始化晚一拍才出现，所以锁在面板真正挂载后再启动。
 *
 * 多层同时打开（如 Modal 上再叠 Drawer、或弹窗里再弹确认框）时按打开顺序成栈：
 * 只有栈顶层持有焦点陷阱并响应 Esc，下层临时挂起；顶层关闭后下层恢复。
 * 这样两个 document 级 focusin 监听不会互相把焦点抢回各自面板（会无限递归）。
 */
import { lockScroll, trapFocus, type CloseReason } from "./_overlay";

export interface ModalLayerOptions {
  onClose: (reason: CloseReason) => void;
  /** 打开时聚焦的元素；缺省为面板内第一个可聚焦元素 */
  initialFocus?: HTMLElement | null;
  closeOnEscape?: boolean;
  /** 是否锁定 body 滚动；容器内渲染（局部模态）时应关闭，默认 true */
  lockScroll?: boolean;
}

interface LayerEntry {
  panel: HTMLElement;
  initialFocus: HTMLElement | null;
  /** 当前是否持有焦点陷阱（仅栈顶层非空） */
  releaseTrap: (() => void) | null;
}

/** 打开的模态层栈（栈顶 = 最后打开的一层） */
const layerStack: LayerEntry[] = [];

/** 仅栈顶层持有焦点陷阱；层切换时挂起 / 恢复下层 */
function syncFocusTrap() {
  const top = layerStack[layerStack.length - 1] ?? null;
  for (const layer of layerStack) {
    if (layer === top) {
      layer.releaseTrap ??= trapFocus(layer.panel, { initialFocus: layer.initialFocus });
    } else if (layer.releaseTrap !== null) {
      const release = layer.releaseTrap;
      layer.releaseTrap = null;
      release();
    }
  }
}

/** 滚动锁定按打开的模态层数计数，全部关闭后才恢复 */
let scrollLockCount = 0;
let releaseBodyScroll: (() => void) | null = null;

function acquireScrollLock(): () => void {
  if (scrollLockCount === 0) releaseBodyScroll = lockScroll();
  scrollLockCount += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    scrollLockCount -= 1;
    if (scrollLockCount === 0) {
      releaseBodyScroll?.();
      releaseBodyScroll = null;
    }
  };
}

export function useModalLayer(
  getOpen: () => boolean,
  getPanel: () => HTMLElement | null,
  options: ModalLayerOptions,
) {
  /** 本实例对应的栈条目（供面板 keydown 判断自己是否最上层） */
  let ownLayer: LayerEntry | null = null;

  $effect(() => {
    const panel = getPanel();
    if (!getOpen() || !panel) return;

    const layer: LayerEntry = { panel, initialFocus: options.initialFocus ?? null, releaseTrap: null };
    ownLayer = layer;
    layerStack.push(layer);
    syncFocusTrap();

    const releaseScroll = options.lockScroll === false ? undefined : acquireScrollLock();

    const onDocKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || (options.closeOnEscape ?? true) === false) return;
      // 只由最上层响应 Esc，避免多层同时关闭
      if (layerStack[layerStack.length - 1] !== layer) return;
      event.preventDefault();
      options.onClose("escape");
    };
    document.addEventListener("keydown", onDocKey);

    return () => {
      document.removeEventListener("keydown", onDocKey);
      ownLayer = null;
      const release = layer.releaseTrap;
      layer.releaseTrap = null;
      release?.();
      const index = layerStack.indexOf(layer);
      if (index >= 0) layerStack.splice(index, 1);
      syncFocusTrap();
      releaseScroll?.();
    };
  });

  return {
    /** 面板上的 keydown：在面板内处理 Esc 并阻断，让内层弹层优先；非最上层不抢 */
    keydown(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      if (ownLayer !== null && layerStack[layerStack.length - 1] !== ownLayer) return;
      if (event.key === "Escape" && (options.closeOnEscape ?? true)) {
        event.preventDefault();
        event.stopPropagation();
        options.onClose("escape");
      }
    },
  };
}
