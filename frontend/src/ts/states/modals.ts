import { createAppStore } from "../../app/state";
import { createAppOwned } from "../../app/application";
const modalHosts = createAppOwned(() => new Set<ModalId>());
export function registerModalHost(id: ModalId): () => void {
  modalHosts().add(id);
  return () => {
    modalHosts().delete(id);
    hideModalAndClearChain(id);
    completeModalHide(id);
  };
}

export type ModalId =
  | "Commandline"
  | "DevOptions"
  | "EventLogViewer"
  | "SimpleModal"
  | "ImportSettings"
  | "CustomText"
  | "SaveCustomText"
  | "SavedTexts"
  | "WordFilter"
  | "CustomGenerator"
  | "QuoteSearch"
  | "QuoteRate"
  | "QuoteReport"
  | "QuoteSubmit"
  | "QuoteApprove"
  | "TestDuration"
  | "ShareTestSettings"
  | "CustomWordAmount"
  | "MobileTestConfig"
  | "PbTables"
  | "MiniResultChartModal"
  | "Cookies"
  | "AddPresetModal"
  | "EditPresetModal"
  | "EditProfile"
  | "LastSignedOutResult"
  | "StreakHourOffset"
  | "UserReport"
  | "EditResultTags"
  | "PractiseWords";

export type ModalVisibility = {
  visible: boolean;
  chained: boolean;
};

type ModalState = {
  openModals: Partial<Record<ModalId, ModalVisibility>>;
  modalStack: ModalId[];
  closing: { id: ModalId; next: ModalId | null } | null;
};

const [modalState, setModalState] = createAppStore<ModalState>({
  openModals: {},
  modalStack: [],
  closing: null,
});

const INDEPENDENT_MODALS: ReadonlySet<ModalId> = new Set(["Cookies"]);

function isIndependentModal(id: ModalId): boolean {
  return INDEPENDENT_MODALS.has(id);
}

export function showModal(id: ModalId): void {
  if (isIndependentModal(id)) {
    setModalState("openModals", id, { visible: true, chained: false });
    return;
  }
  if (modalState.closing !== null) {
    setModalState("closing", { id: modalState.closing.id, next: id });
    return;
  }
  const currentlyOpenModal = getCurrentlyOpenModal();

  if (currentlyOpenModal !== null && currentlyOpenModal !== id) {
    setModalState((state) => ({
      modalStack: [...state.modalStack, currentlyOpenModal],
      closing: { id: currentlyOpenModal, next: id },
    }));

    setModalState("openModals", currentlyOpenModal, {
      visible: false,
      chained: true,
    });
    if (!modalHosts().has(currentlyOpenModal)) {
      completeModalHide(currentlyOpenModal);
    }
  } else {
    setModalState("openModals", id, { visible: true, chained: false });
  }
}
export function hideModal(id: ModalId): void {
  if (isIndependentModal(id)) {
    if (!isModalOpen(id)) return;
    setModalState("openModals", id, { visible: false, chained: false });
    return;
  }
  if (modalState.closing !== null || !isModalOpen(id)) return;
  const stackCopy = [...modalState.modalStack];
  const previousModal = stackCopy.pop();

  setModalState("closing", { id, next: previousModal ?? null });
  if (previousModal !== undefined) {
    setModalState({
      modalStack: stackCopy,
    });

    setModalState("openModals", id, { visible: false, chained: true });
  } else {
    setModalState("openModals", id, { visible: false, chained: false });
  }
  if (!modalHosts().has(id)) completeModalHide(id);
}

/** Animation acknowledgement cannot be mistaken for another close request. */
export function completeModalHide(id: ModalId): void {
  if (modalState.closing?.id !== id) return;
  const { next } = modalState.closing;
  setModalState("closing", null);
  if (next !== null) {
    setModalState("openModals", next, { visible: true, chained: true });
  }
}

export function hideModalAndClearChain(id: ModalId): void {
  if (isIndependentModal(id)) {
    hideModal(id);
    return;
  }
  setModalState({
    modalStack: [],
    closing: modalState.closing && { id: modalState.closing.id, next: null },
  });

  hideModal(id);
}

export function getModalVisibility(id: ModalId): ModalVisibility | null {
  return modalState.openModals[id] ?? null;
}

export function isModalOpen(id: ModalId): boolean {
  return modalState.openModals[id]?.visible === true;
}

export function isModalChained(id: ModalId): boolean {
  return modalState.openModals[id]?.chained === true;
}

function getCurrentlyOpenModal(): ModalId | null {
  for (const [id, visibility] of Object.entries(modalState.openModals)) {
    if (visibility?.visible && !isIndependentModal(id as ModalId)) {
      return id as ModalId;
    }
  }
  return null;
}
