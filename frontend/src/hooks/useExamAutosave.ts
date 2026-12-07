import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../services/api';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'offline_queued' | 'error';

export interface PendingAnswerPacket {
  assessmentQuestionId: string;
  answerPayload: Record<string, unknown>;
  codeSubmission?: string;
  codeLanguage?: string;
  isCleared?: boolean;
  isMarkedForReview?: boolean;
  clientSequence: number;
  clientSavedAt: string;
}

function getQueueKey(attemptId: string): string {
  return `lms_pending_answers_${attemptId}`;
}

export function loadPendingQueue(attemptId: string): Record<string, PendingAnswerPacket> {
  try {
    const raw = localStorage.getItem(getQueueKey(attemptId));
    return raw ? (JSON.parse(raw) as Record<string, PendingAnswerPacket>) : {};
  } catch {
    return {};
  }
}

function savePendingQueue(attemptId: string, queue: Record<string, PendingAnswerPacket>): void {
  try {
    if (Object.keys(queue).length === 0) {
      localStorage.removeItem(getQueueKey(attemptId));
    } else {
      localStorage.setItem(getQueueKey(attemptId), JSON.stringify(queue));
    }
  } catch {
    // storage quota fallback
  }
}

export function useExamAutosave(attemptId: string | null) {
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [pendingCount, setPendingCount] = useState(0);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const sequenceRef = useRef<number>(Date.now());
  const flushingRef = useRef(false);

  const sendPacket = useCallback(
    async (packet: PendingAnswerPacket): Promise<boolean> => {
      if (!attemptId) return false;
      try {
        const res = await apiRequest<{ saved: boolean; serverSavedAt: string }>(
          `/exam-engine/attempts/${attemptId}/autosave`,
          {
            method: 'POST',
            body: JSON.stringify(packet),
          }
        );
        setLastSavedAt(res.serverSavedAt);
        return true;
      } catch {
        return false;
      }
    },
    [attemptId]
  );

  const flushPendingQueue = useCallback(async () => {
    if (!attemptId || flushingRef.current) return;
    const queue = loadPendingQueue(attemptId);
    const entries = Object.values(queue);
    if (entries.length === 0) {
      setPendingCount(0);
      return;
    }

    flushingRef.current = true;
    setStatus('saving');
    const remaining: Record<string, PendingAnswerPacket> = { ...queue };

    for (const pkt of entries) {
      const ok = await sendPacket(pkt);
      if (ok) {
        delete remaining[pkt.assessmentQuestionId];
      }
    }

    savePendingQueue(attemptId, remaining);
    const remCount = Object.keys(remaining).length;
    setPendingCount(remCount);
    setStatus(remCount === 0 ? 'saved' : navigator.onLine ? 'error' : 'offline_queued');
    flushingRef.current = false;
  }, [attemptId, sendPacket]);

  useEffect(() => {
    if (!attemptId) return;
    const existing = loadPendingQueue(attemptId);
    setPendingCount(Object.keys(existing).length);
    if (Object.keys(existing).length > 0 && navigator.onLine) {
      void flushPendingQueue();
    }

    const onOnline = () => {
      void flushPendingQueue();
    };
    const interval = setInterval(() => {
      if (navigator.onLine) {
        void flushPendingQueue();
      }
    }, 10000);

    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('online', onOnline);
      clearInterval(interval);
    };
  }, [attemptId, flushPendingQueue]);

  const queueAndSave = useCallback(
    async (input: Omit<PendingAnswerPacket, 'clientSequence' | 'clientSavedAt'>) => {
      if (!attemptId) return;
      sequenceRef.current += 1;
      const packet: PendingAnswerPacket = {
        ...input,
        clientSequence: sequenceRef.current,
        clientSavedAt: new Date().toISOString(),
      };

      // Always persist locally first for zero-loss offline recovery
      const queue = loadPendingQueue(attemptId);
      queue[packet.assessmentQuestionId] = packet;
      savePendingQueue(attemptId, queue);
      setPendingCount(Object.keys(queue).length);

      if (!navigator.onLine) {
        setStatus('offline_queued');
        return;
      }

      setStatus('saving');
      const ok = await sendPacket(packet);
      if (ok) {
        const latestQueue = loadPendingQueue(attemptId);
        if (latestQueue[packet.assessmentQuestionId]?.clientSequence === packet.clientSequence) {
          delete latestQueue[packet.assessmentQuestionId];
          savePendingQueue(attemptId, latestQueue);
        }
        const rem = Object.keys(latestQueue).length;
        setPendingCount(rem);
        setStatus(rem === 0 ? 'saved' : 'offline_queued');
      } else {
        setStatus(navigator.onLine ? 'error' : 'offline_queued');
      }
    },
    [attemptId, sendPacket]
  );

  return {
    status,
    pendingCount,
    lastSavedAt,
    queueAndSave,
    flushPendingQueue,
  };
}
