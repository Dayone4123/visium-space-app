
import React, { useState, useEffect } from 'react';
import { Modal } from './Modal';
import { Chat } from './Chat';
import { ContentSkeleton } from './ui/LoadingSkeleton';
import { User, ChatMessage, UserRole } from '../types';
import { fetchSupportMessages, sendSupportMessage, subscribeToSupportMessages, applyChatRealtime, markSupportMessagesAsRead, requestSupportTelegramNotify } from '../services/dataService';
import { ensureGuestSupportSession } from '../services/guestSupport';

interface SupportChatModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User | null; // Разрешаем null для гостей

  // Optional props for controlled mode
  messages?: ChatMessage[];
  onSendMessage?: (text: string, attachmentUrl?: string | null, attachmentName?: string) => void;
}

export const SupportChatModal: React.FC<SupportChatModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  messages: externalMessages,
  onSendMessage: externalOnSendMessage
}) => {
  const [internalMessages, setInternalMessages] = useState<ChatMessage[]>([]);
  const [activeUser, setActiveUser] = useState<User | null>(null);

  useEffect(() => {
    let live = true;
    if (currentUser) {
      setActiveUser(currentUser);
    } else {
      setActiveUser(null);
      void ensureGuestSupportSession().then((session) => {
        if (!live) return;
        setActiveUser({
          id: `guest:${session.guestId}`,
          name: 'Посетитель',
          role: UserRole.CLIENT
        });
      }).catch(() => {
        if (live) setActiveUser(null);
      });
    }
    return () => { live = false; };
  }, [currentUser, isOpen]);

  // Realtime Subscription Logic
  useEffect(() => {
    if (isOpen && activeUser && !externalMessages) {
      const type = currentUser ? 'user' : 'guest';
      const id = activeUser.id;

      const load = async () => {
        const msgs = await fetchSupportMessages(id, type);
        setInternalMessages(msgs);
        if (currentUser) {
          try {
            await markSupportMessagesAsRead(currentUser.id, 'admin');
          } catch (err) {
            console.error('[support] mark as read failed', err);
          }
        }
      };
      load();

      if (type === 'guest') {
        const timer = window.setInterval(load, 8000);
        return () => window.clearInterval(timer);
      }

      const sub = subscribeToSupportMessages(id, type, (payload) => {
        setInternalMessages((prev) => applyChatRealtime(prev, payload));
        if (currentUser && payload.eventType === 'INSERT' && payload.new?.senderId === 'admin') {
          void markSupportMessagesAsRead(currentUser.id, 'admin').catch((err) => {
            console.error('[support] mark as read failed', err);
          });
        }
      });

      return () => {
        sub.unsubscribe();
      };
    }
  }, [isOpen, activeUser, currentUser, externalMessages]);

  const handleInternalSendMessage = async (text: string, attachmentUrl?: string | null, attachmentName?: string) => {
    if (!activeUser) return;
    try {
      const uid = currentUser ? currentUser.id : null;
      const gid = currentUser ? null : activeUser.id;

      const newMsg = await sendSupportMessage(uid, gid, text, 'user', attachmentUrl);
      if (currentUser) requestSupportTelegramNotify(newMsg.id);

      // Оптимистичное добавление
      setInternalMessages(prev => {
        if (prev.some(m => m.id === newMsg.id)) return prev;
        return [...prev, newMsg];
      });
    } catch (e) {
      console.error(e);
      alert('Ошибка отправки сообщения');
    }
  };

  const handleInternalDelete = (msgId: string) => {
    setInternalMessages(prev => prev.filter(m => m.id !== msgId));
  };

  const displayMessages = externalMessages || internalMessages;
  const handleSend = externalOnSendMessage || handleInternalSendMessage;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Центр поддержки" maxWidth="max-w-xl" panelClassName="vz-help-dialog vz-help-chat" followVisualViewport fixedContent>
      <div className="vz-help-support-body flex-1 min-h-0 flex flex-col">
        <div className="vz-help-support-intro">
          <span>Служба поддержки ВИЗИУМ</span>
          <p>Задайте вопрос или опишите проблему.</p>
        </div>
        <div className="flex-1 overflow-hidden relative flex flex-col">
          {activeUser || externalMessages ? (
            <Chat hideHeader
              currentUser={activeUser || { id: 'guest', name: 'Guest', role: UserRole.CLIENT }}
              messages={displayMessages}
              onSendMessage={handleSend}
              onDeleteMessage={currentUser && !externalMessages ? handleInternalDelete : undefined}
              projectId={`support-chat`}
              customTitle="Чат со специалистом"
              isVisible={isOpen} // Pass visibility based on modal open state
            />
          ) : (
            <div className="p-4"><ContentSkeleton kind="rows" label="Загрузка чата" count={3}/></div>
          )}
        </div>
      </div>
    </Modal>
  );
};
