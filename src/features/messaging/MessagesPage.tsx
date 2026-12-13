import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Check,
  CheckCheck,
  Flag,
  Image as ImageIcon,
  Send,
  Video,
  MessageSquare,
} from 'lucide-react';
import { useAuth } from '@/app/providers/AuthProvider';
import { useToast } from '@/components/common/Toast';
import { supabase } from '@/lib/supabase/client';
import { messageSchema } from '@/lib/validation/schemas';
import { fetchSignedUrls, uploadValidatedImage } from '@/services/mediaService';
import { formatLocalTimestamp } from '@/lib/config/regions';
import { VideoCallModal } from '@/features/messaging/VideoCallModal';
import { ReportBlockModal } from '@/features/moderation/ReportBlockModal';
import type { ChatMessage } from '@/types/database';

interface ConversationSummary {
  conversationId: string;
  otherUserId: string;
  otherName: string;
  otherPhotoPath: string | null;
  otherTimezone?: string;
}

export const MessagesPage: React.FC = () => {
  const { conversationId } = useParams<{ conversationId?: string }>();
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { notify } = useToast();

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [avatarUrls, setAvatarUrls] = useState<Record<string, string>>({});
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [attachmentUrls, setAttachmentUrls] = useState<Record<string, string>>({});
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [otherTyping, setOtherTyping] = useState(false);
  const [inCall, setInCall] = useState(false);
  const [reportTarget, setReportTarget] = useState<{ userId: string; name: string; msgId?: string } | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  // Load active conversations
  useEffect(() => {
    if (!user?.id) return;
    supabase
      .from('matches')
      .select('user_a_id, user_b_id, conversations(id)')
      .eq('status', 'active')
      .then(async ({ data, error }) => {
        if (error) {
          notify('Failed to load conversations', 'error', error.message);
          return;
        }
        const rows = data ?? [];
        const otherIds = rows.map((r) => (r.user_a_id === user.id ? r.user_b_id : r.user_a_id));
        if (otherIds.length === 0) {
          setConversations([]);
          return;
        }
        const [{ data: profs }, { data: photos }] = await Promise.all([
          supabase.from('profiles').select('id, display_name').in('id', otherIds),
          supabase.from('user_photos').select('user_id, storage_path, is_primary').in('user_id', otherIds),
        ]);
        const profMap = new Map((profs ?? []).map((p) => [p.id, p.display_name]));
        const photoMap = new Map<string, string>();
        for (const ph of photos ?? []) {
          if (!photoMap.has(ph.user_id) || ph.is_primary) {
            photoMap.set(ph.user_id, ph.storage_path);
          }
        }
        const photoPaths = Array.from(photoMap.values());
        if (photoPaths.length > 0) {
          setAvatarUrls(await fetchSignedUrls('profile-photos', photoPaths));
        }

        const list: ConversationSummary[] = [];
        for (const r of rows) {
          const convRaw = r.conversations as unknown as Array<{ id: string }> | { id: string } | null;
          const conv = Array.isArray(convRaw) ? convRaw[0] : convRaw;
          if (!conv) continue;
          const oid = r.user_a_id === user.id ? r.user_b_id : r.user_a_id;
          list.push({
            conversationId: conv.id,
            otherUserId: oid,
            otherName: profMap.get(oid) ?? 'Match',
            otherPhotoPath: photoMap.get(oid) ?? null,
          });
        }
        setConversations(list);
      });
  }, [user?.id]);

  const activeConv = conversations.find((c) => c.conversationId === conversationId) ?? null;

  // Load messages + subscribe to Realtime
  useEffect(() => {
    if (!conversationId || !user?.id) return;

    supabase
      .from('messages')
      .select('id, conversation_id, sender_id, content, message_type, created_at, message_attachments(id, storage_path, mime_type), message_reads(user_id)')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true })
      .limit(100)
      .then(async ({ data, error }) => {
        if (error) {
          notify('Failed to load messages', 'error', error.message);
          return;
        }
        const formatted: ChatMessage[] = (data ?? []).map((m: Record<string, unknown>) => {
          const reads = (m.message_reads as Array<{ user_id: string }>) ?? [];
          return {
            id: m.id as string,
            conversation_id: m.conversation_id as string,
            sender_id: m.sender_id as string,
            content: m.content as string,
            message_type: m.message_type as 'text' | 'image' | 'system',
            created_at: m.created_at as string,
            attachments: (m.message_attachments as ChatMessage['attachments']) ?? [],
            read_by_other: reads.some((r) => r.user_id !== user.id),
          };
        });
        setMessages(formatted);

        const paths = formatted.flatMap((m) => (m.attachments ?? []).map((a) => a.storage_path));
        if (paths.length > 0) {
          setAttachmentUrls(await fetchSignedUrls('chat-attachments', paths));
        }

        // Mark unread messages from other user as read
        const unreadIds = formatted
          .filter((m) => m.sender_id !== user.id)
          .map((m) => m.id);
        for (const mid of unreadIds) {
          void supabase
            .from('message_reads')
            .upsert({ message_id: mid, user_id: user.id }, { onConflict: 'message_id,user_id' });
        }
      });

    const channel = supabase
      .channel(`chat:${conversationId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${conversationId}` },
        (payload) => {
          const msg = payload.new as ChatMessage;
          setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
          if (msg.sender_id !== user.id) {
            void supabase
              .from('message_reads')
              .upsert({ message_id: msg.id, user_id: user.id }, { onConflict: 'message_id,user_id' });
          }
        }
      )
      .on('broadcast', { event: 'typing' }, (payload) => {
        if (payload.payload?.userId !== user.id) {
          setOtherTyping(true);
          setTimeout(() => setOtherTyping(false), 2500);
        }
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [conversationId, user?.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!conversationId || !user?.id) return;
    const parsed = messageSchema.safeParse({ content: text });
    if (!parsed.success) {
      notify('Invalid message', 'error', parsed.error.issues[0]?.message);
      return;
    }

    setSending(true);
    try {
      const { data: inserted, error } = await supabase
        .from('messages')
        .insert({
          conversation_id: conversationId,
          sender_id: user.id,
          content: parsed.data.content,
          message_type: 'text',
        })
        .select('id, conversation_id, sender_id, content, message_type, created_at')
        .single();
      if (error) throw error;
      if (inserted) {
        const msg = inserted as ChatMessage;
        setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      }
      setText('');
    } catch (err) {
      notify('Send failed', 'error', err instanceof Error ? err.message : 'Try again');
    } finally {
      setSending(false);
    }
  };

  const handleImageShare = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !conversationId || !user?.id) return;
    try {
      const uploaded = await uploadValidatedImage(file, 'chat-attachments', conversationId);
      const { data: msg, error } = await supabase
        .from('messages')
        .insert({
          conversation_id: conversationId,
          sender_id: user.id,
          content: 'Shared a photo',
          message_type: 'image',
        })
        .select()
        .single();
      if (error) throw error;

      await supabase.from('message_attachments').insert({
        message_id: msg.id,
        storage_path: uploaded.storage_path,
        mime_type: uploaded.mime_type,
        byte_size: uploaded.byte_size,
      });

      const hydratedMsg: ChatMessage = {
        ...(msg as ChatMessage),
        attachments: [
          {
            id: crypto.randomUUID(),
            storage_path: uploaded.storage_path,
            mime_type: uploaded.mime_type,
          },
        ],
      };
      setMessages((prev) => (prev.some((m) => m.id === hydratedMsg.id) ? prev : [...prev, hydratedMsg]));

      if (uploaded.signed_url) {
        setAttachmentUrls((prev) => ({ ...prev, [uploaded.storage_path]: uploaded.signed_url! }));
      }
    } catch (err) {
      notify('Image share failed', 'error', err instanceof Error ? err.message : 'Try again');
    } finally {
      e.target.value = '';
    }
  };

  const notifyTyping = () => {
    if (!conversationId || !user?.id) return;
    void supabase.channel(`chat:${conversationId}`).send({
      type: 'broadcast',
      event: 'typing',
      payload: { userId: user.id },
    });
  };

  return (
    <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden grid md:grid-cols-3 min-h-[75vh]">
      {/* Conversation List */}
      <div className="border-r border-slate-100 p-4 space-y-2">
        <h1 className="font-display font-bold text-lg px-2 mb-3">Messages</h1>
        {conversations.length === 0 ? (
          <p className="text-xs text-slate-500 px-2">Match with someone to start chatting.</p>
        ) : (
          conversations.map((c) => (
            <button
              key={c.conversationId}
              type="button"
              onClick={() => navigate(`/app/messages/${c.conversationId}`)}
              className={`w-full text-left px-3 py-2.5 rounded-2xl text-sm font-semibold transition-colors flex items-center gap-3 ${
                c.conversationId === conversationId
                  ? 'bg-rose-50 text-[#FF4D78]'
                  : 'hover:bg-slate-50 text-slate-700'
              }`}
            >
              {c.otherPhotoPath && avatarUrls[c.otherPhotoPath] ? (
                <img src={avatarUrls[c.otherPhotoPath]} alt={c.otherName} className="w-9 h-9 rounded-full object-cover shrink-0" />
              ) : (
                <span className="w-9 h-9 rounded-full gradient-brand text-white text-xs font-bold flex items-center justify-center shrink-0">
                  {c.otherName[0]}
                </span>
              )}
              <span className="truncate">{c.otherName}</span>
            </button>
          ))
        )}
      </div>

      {/* Chat Thread */}
      <div className="md:col-span-2 flex flex-col">
        {!activeConv ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-500">
            <MessageSquare className="w-10 h-10 text-slate-300 mb-2" />
            <p className="text-sm font-medium">Select a conversation to start messaging</p>
          </div>
        ) : (
          <>
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-3">
                {activeConv.otherPhotoPath && avatarUrls[activeConv.otherPhotoPath] ? (
                  <img src={avatarUrls[activeConv.otherPhotoPath]} alt={activeConv.otherName} className="w-9 h-9 rounded-full object-cover" />
                ) : (
                  <span className="w-9 h-9 rounded-full gradient-brand text-white text-xs font-bold flex items-center justify-center">
                    {activeConv.otherName[0]}
                  </span>
                )}
                <div>
                  <h2 className="font-display font-bold text-base">{activeConv.otherName}</h2>
                  {otherTyping && <p className="text-xs text-[#FF4D78]">Typing...</p>}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setInCall(true)}
                  aria-label="Start video call"
                  className="p-2 rounded-full bg-violet-50 text-[#8B5CF6] hover:bg-violet-100"
                >
                  <Video className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setReportTarget({ userId: activeConv.otherUserId, name: activeConv.otherName })}
                  aria-label="Report or block user"
                  className="p-2 rounded-full hover:bg-rose-50 text-slate-500 hover:text-rose-600"
                >
                  <Flag className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3 max-h-[55vh]">
              {messages.map((m) => {
                const isMe = m.sender_id === user?.id;
                return (
                  <div key={m.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[75%] rounded-2xl px-4 py-2.5 text-sm ${
                        isMe ? 'gradient-brand text-white' : 'bg-slate-100 text-[#202124]'
                      }`}
                    >
                      {m.attachments?.map((att) =>
                        attachmentUrls[att.storage_path] ? (
                          <img
                            key={att.id}
                            src={attachmentUrls[att.storage_path]}
                            alt="Shared attachment"
                            className="rounded-xl mb-2 max-h-56 object-cover"
                          />
                        ) : null
                      )}
                      <p className="whitespace-pre-wrap break-words">{m.content}</p>
                      <div className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${isMe ? 'text-white/80' : 'text-slate-500'}`}>
                        <span>{formatLocalTimestamp(m.created_at, profile?.timezone)}</span>
                        {isMe && (m.read_by_other ? <CheckCheck className="w-3 h-3" /> : <Check className="w-3 h-3" />)}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>

            <form onSubmit={sendMessage} className="p-4 border-t border-slate-100 flex items-center gap-2">
              <label className="p-2.5 rounded-full hover:bg-slate-100 text-slate-500 cursor-pointer" aria-label="Share photo">
                <ImageIcon className="w-5 h-5" />
                <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleImageShare} />
              </label>
              <input
                type="text"
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  notifyTyping();
                }}
                placeholder="Write a message..."
                className="flex-1 rounded-full border border-slate-200 px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#FF4D78]"
              />
              <button
                type="submit"
                disabled={sending || !text.trim()}
                aria-label="Send message"
                className="p-2.5 rounded-full gradient-brand text-white disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </>
        )}
      </div>

      {inCall && activeConv && user?.id && (
        <VideoCallModal
          conversationId={activeConv.conversationId}
          currentUserId={user.id}
          peerUserId={activeConv.otherUserId}
          peerName={activeConv.otherName}
          onClose={() => setInCall(false)}
        />
      )}

      {reportTarget && (
        <ReportBlockModal
          targetUserId={reportTarget.userId}
          targetName={reportTarget.name}
          reportedMessageId={reportTarget.msgId}
          onClose={() => setReportTarget(null)}
          onDone={() => {
            setReportTarget(null);
            navigate('/app/matches');
          }}
        />
      )}
    </div>
  );
};
