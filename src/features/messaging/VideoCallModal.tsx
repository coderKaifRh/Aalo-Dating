import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, PhoneOff, Video, VideoOff } from 'lucide-react';
import { supabase } from '@/lib/supabase/client';
import { useToast } from '@/components/common/Toast';

interface VideoCallModalProps {
  conversationId: string;
  currentUserId: string;
  peerUserId: string;
  peerName: string;
  onClose: () => void;
}

function getIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];
  const turnUrl = import.meta.env.VITE_TURN_URL as string | undefined;
  const turnUser = import.meta.env.VITE_TURN_USERNAME as string | undefined;
  const turnCred = import.meta.env.VITE_TURN_CREDENTIAL as string | undefined;
  if (turnUrl && turnUser && turnCred) {
    servers.push({ urls: turnUrl, username: turnUser, credential: turnCred });
  }
  return servers;
}

export const VideoCallModal: React.FC<VideoCallModalProps> = ({
  conversationId,
  currentUserId,
  peerUserId,
  peerName,
  onClose,
}) => {
  const { notify } = useToast();
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [status, setStatus] = useState<'connecting' | 'ringing' | 'connected' | 'failed'>('connecting');
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);

  useEffect(() => {
    let active = true;
    const pc = new RTCPeerConnection({ iceServers: getIceServers() });
    pcRef.current = pc;

    const sendSignal = async (signal_type: string, payload: Record<string, unknown>) => {
      await supabase.from('call_signals').insert({
        conversation_id: conversationId,
        caller_id: currentUserId,
        callee_id: peerUserId,
        signal_type,
        payload,
      });
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        void sendSignal('ice_candidate', event.candidate.toJSON() as Record<string, unknown>);
      }
    };

    pc.ontrack = (event) => {
      if (remoteVideoRef.current && event.streams[0]) {
        remoteVideoRef.current.srcObject = event.streams[0];
        setStatus('connected');
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        setStatus('failed');
      }
    };

    navigator.mediaDevices
      .getUserMedia({ video: true, audio: true })
      .then(async (stream) => {
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (localVideoRef.current) localVideoRef.current.srcObject = stream;
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        setStatus('ringing');
        await sendSignal('offer', { sdp: offer.sdp, type: offer.type });
      })
      .catch(() => {
        notify('Camera/Microphone permission denied', 'error');
        setStatus('failed');
      });

    const channel = supabase
      .channel(`call:${conversationId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'call_signals', filter: `conversation_id=eq.${conversationId}` },
        async (payload) => {
          const sig = payload.new as {
            caller_id: string;
            signal_type: string;
            payload: Record<string, unknown>;
          };
          if (sig.caller_id === currentUserId) return;

          if (sig.signal_type === 'offer') {
            await pc.setRemoteDescription(new RTCSessionDescription(sig.payload as unknown as RTCSessionDescriptionInit));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await sendSignal('answer', { sdp: answer.sdp, type: answer.type });
          } else if (sig.signal_type === 'answer') {
            await pc.setRemoteDescription(new RTCSessionDescription(sig.payload as unknown as RTCSessionDescriptionInit));
          } else if (sig.signal_type === 'ice_candidate') {
            await pc.addIceCandidate(new RTCIceCandidate(sig.payload as unknown as RTCIceCandidateInit));
          } else if (sig.signal_type === 'end' || sig.signal_type === 'reject') {
            onClose();
          }
        }
      )
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      pc.close();
    };
  }, [conversationId, currentUserId, peerUserId, notify, onClose]);

  const endCall = async () => {
    await supabase.from('call_signals').insert({
      conversation_id: conversationId,
      caller_id: currentUserId,
      callee_id: peerUserId,
      signal_type: 'end',
      payload: {},
    });
    onClose();
  };

  const toggleMic = () => {
    streamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = micMuted;
    });
    setMicMuted((m) => !m);
  };

  const toggleCam = () => {
    streamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = camOff;
    });
    setCamOff((c) => !c);
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#111827] text-white flex flex-col justify-between p-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-display text-xl font-bold">{peerName}</h2>
          <p className="text-xs text-slate-300 capitalize">{status} • End-to-end WebRTC (unrecorded)</p>
        </div>
      </div>

      <div className="relative flex-1 my-4 rounded-3xl overflow-hidden bg-slate-900 flex items-center justify-center">
        <video ref={remoteVideoRef} autoPlay playsInline className="w-full h-full object-cover" />
        <video
          ref={localVideoRef}
          autoPlay
          muted
          playsInline
          className="absolute bottom-4 right-4 w-36 h-48 rounded-2xl object-cover border-2 border-white/20 shadow-lg bg-black"
        />
      </div>

      <div className="flex items-center justify-center gap-4">
        <button
          type="button"
          onClick={toggleMic}
          aria-label="Toggle microphone"
          className={`p-4 rounded-full ${micMuted ? 'bg-rose-600' : 'bg-white/15 hover:bg-white/25'}`}
        >
          {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
        </button>
        <button
          type="button"
          onClick={() => void endCall()}
          aria-label="End call"
          className="p-4 rounded-full bg-rose-600 hover:bg-rose-700"
        >
          <PhoneOff className="w-6 h-6" />
        </button>
        <button
          type="button"
          onClick={toggleCam}
          aria-label="Toggle camera"
          className={`p-4 rounded-full ${camOff ? 'bg-rose-600' : 'bg-white/15 hover:bg-white/25'}`}
        >
          {camOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
        </button>
      </div>
    </div>
  );
};
