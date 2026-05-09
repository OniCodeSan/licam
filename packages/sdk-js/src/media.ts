/**
 * MediaAdapter — bridge between a LiveKit `Room` and Aurora's event surface.
 *
 * Importing this entry pulls a peer dep on `livekit-client`. Tree-shakers
 * leave it out of the main bundle when consumers don't import this entry.
 *
 * Strict boundary:
 *   - LiveKit owns transport, tracks, signaling.
 *   - Aurora owns orchestration, auth, presence, events.
 *   This adapter is the ONLY place LiveKit types appear in the SDK.
 *
 * Usage:
 *
 *   import { Room } from 'livekit-client';
 *   import { AuroraRoom } from '@aurora/sdk-js';
 *   import { MediaAdapter } from '@aurora/sdk-js/media';
 *
 *   const auroraRoom = new AuroraRoom({...});
 *   const lkRoom = new Room();
 *   const media = new MediaAdapter(auroraRoom, lkRoom);
 *   await media.connect(livekitUrl, livekitToken);
 *   …
 *   media.disconnect();   // detaches but keeps the AuroraRoom intact
 */
import type { Participant, Room as LiveKitRoom, TrackPublication } from 'livekit-client';
import type { AuroraRoom } from './room.js';
import type { AuroraEventMap } from './types.js';

type EmitFn = <E extends keyof AuroraEventMap>(event: E, payload: AuroraEventMap[E]) => void;

export interface MediaAdapterOptions {
  /** Forward `participant:speaking` events. Default: true. */
  forwardSpeaking?: boolean;
}

export class MediaAdapter {
  private detach: Array<() => void> = [];

  constructor(
    private readonly auroraRoom: AuroraRoom,
    private readonly lkRoom: LiveKitRoom,
    private readonly opts: MediaAdapterOptions = {},
  ) {
    this.bind();
  }

  async connect(livekitUrl: string, livekitToken: string): Promise<void> {
    await this.lkRoom.connect(livekitUrl, livekitToken, { autoSubscribe: true });
  }

  disconnect(): void {
    for (const off of this.detach) off();
    this.detach = [];
    void this.lkRoom.disconnect();
  }

  private bind(): void {
    // Reach into the AuroraRoom's emitter without exposing it publicly.
    const emit: EmitFn = (event, payload) => {
      (this.auroraRoom as unknown as { emitter: { emit: EmitFn } }).emitter.emit(event, payload);
    };

    const lk = this.lkRoom;

    const onConnected = () => emit('media:connected', { livekitRoom: lk.name });
    const onDisconnected = (reason?: unknown) =>
      emit('media:disconnected', { reason: stringifyReason(reason) });
    const onReconnecting = () => emit('media:reconnecting', {});
    const onConnectionStateChanged = (state: unknown) => {
      if (state === 'failed') emit('media:failed', { reason: 'connection_state_failed' });
    };
    const onTrackPublished = (pub: TrackPublication, participant: Participant) =>
      emit('track:published', {
        identity: participant.identity,
        trackSid: pub.trackSid,
        kind: pub.kind as 'audio' | 'video' | 'data',
      });
    const onTrackUnpublished = (pub: TrackPublication, participant: Participant) =>
      emit('track:unpublished', {
        identity: participant.identity,
        trackSid: pub.trackSid,
        kind: pub.kind as 'audio' | 'video' | 'data',
      });
    const onActiveSpeakersChanged = (speakers: Participant[]) => {
      if (this.opts.forwardSpeaking === false) return;
      // Phase 2.5 emits speakers as they appear in this event. We don't yet
      // diff against prior state to fire `speaking: false`; consumers can
      // derive that from the absence of an identity in the next event.
      for (const p of speakers)
        emit('participant:speaking', { identity: p.identity, speaking: true });
    };

    // LiveKit's typed event names vary by version; cast to `never` to keep
    // the bridge tolerant across minor releases.
    lk.on('connected' as never, onConnected as never);
    lk.on('disconnected' as never, onDisconnected as never);
    lk.on('reconnecting' as never, onReconnecting as never);
    lk.on('connectionStateChanged' as never, onConnectionStateChanged as never);
    lk.on('trackPublished' as never, onTrackPublished as never);
    lk.on('localTrackPublished' as never, onTrackPublished as never);
    lk.on('trackUnpublished' as never, onTrackUnpublished as never);
    lk.on('localTrackUnpublished' as never, onTrackUnpublished as never);
    lk.on('activeSpeakersChanged' as never, onActiveSpeakersChanged as never);

    this.detach = [
      () => lk.off('connected' as never, onConnected as never),
      () => lk.off('disconnected' as never, onDisconnected as never),
      () => lk.off('reconnecting' as never, onReconnecting as never),
      () => lk.off('connectionStateChanged' as never, onConnectionStateChanged as never),
      () => lk.off('trackPublished' as never, onTrackPublished as never),
      () => lk.off('localTrackPublished' as never, onTrackPublished as never),
      () => lk.off('trackUnpublished' as never, onTrackUnpublished as never),
      () => lk.off('localTrackUnpublished' as never, onTrackUnpublished as never),
      () => lk.off('activeSpeakersChanged' as never, onActiveSpeakersChanged as never),
    ];
  }
}

function stringifyReason(r: unknown): string {
  if (r === undefined || r === null) return 'unknown';
  if (typeof r === 'string') return r;
  if (typeof r === 'number') return String(r);
  return JSON.stringify(r).slice(0, 200);
}
