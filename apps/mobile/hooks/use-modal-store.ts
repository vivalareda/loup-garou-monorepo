import type React from 'react';
import { create } from 'zustand';
import type { RoleIconName } from '@/components/role-icons';

export type ModalState =
  | { type: 'CUPID'; open: true }
  | { type: 'LOVER'; open: true }
  | { type: 'SEER'; open: true }
  | { type: 'SEER-RESULT'; open: true }
  | { type: 'GUARD'; open: true }
  | { type: 'WEREWOLVES'; open: true }
  | { type: 'WITCH-HEAL'; open: true }
  | { type: 'WITCH-POISON'; open: true }
  | { type: 'HUNTER'; open: true }
  | { type: 'DAY-VOTE'; open: true }
  | { type: 'CAPTAIN'; open: true }
  | { type: 'SCAPEGOAT'; open: true }
  | { open: false };

type ModalType = 'confirm' | 'selection' | 'yes-no';

export type ModalData = {
  type: ModalType;
  /** Left out when the body says it all (the seer's vision). */
  title?: string;
  /** The role badge on the sheet's top edge; left out for news that asks
   * nothing of the player (the lovers' alert). */
  icon?: RoleIconName | 'CAPTAIN';
  data: string[] | React.ReactNode;
  selectionCount?: number;
  buttonDelay?: number;
  werewolfModal?: boolean;
  autoConfirm?: boolean;
  hideConfirmButton?: boolean;
  /** Optional skip action (e.g. the witch may skip poison). When present, the
   * modal renders a Skip button alongside Confirm. */
  onSkip?: () => void;
  /** Label for the optional Skip button. */
  skipLabel?: string;
  /** Label for the Confirm button, or a yes-no modal's yes (defaults to
   * "Confirmer" / "Oui"). */
  confirmLabel?: string;
  /** Label for a yes-no modal's no (defaults to "Non"). */
  declineLabel?: string;
  onConfirm?: (...args: any[]) => any;
  disableButtonCondition?: (...args: any[]) => any;
};

type ModalStore = {
  type: ModalType | null;
  modalData: ModalData | null;
  isOpen: boolean;
  selectionCount?: number;
  buttonDelay?: number;
  syncSelection?: boolean;
  werewolfModal?: boolean;
  autoConfirm?: boolean;
  hideConfirmButton?: boolean;
  modalState: ModalState;
  setModalState: (state: ModalState) => void;
  closeModal: () => void;
  openModal: (data: ModalData) => void;
  disableButtonCondition?: () => void;
};

export const useModalStore = create<ModalStore>((set) => ({
  type: null,
  modalData: null,
  isOpen: false,
  modalState: {
    open: false,
  },
  closeModal: () => {
    set({
      modalData: null,
      isOpen: false,
      modalState: {
        open: false,
      },
    });
  },
  openModal: (modalData: ModalData) =>
    set({
      modalData,
      isOpen: true,
    }),
  setModalState(state) {
    set({
      modalState: state,
    });
  },
}));
