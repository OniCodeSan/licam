/**
 * Tiny Aurora REST client for the loadtest harness.
 * Uses fetch (Node 20+ has it built-in).
 */
export interface CreatedRoom {
  id: string;
  projectId: string;
}

export interface JoinToken {
  embedToken: string;
  livekitUrl: string;
  livekitToken: string;
  livekitRoom: string;
  roomId: string;
  sessionId: string;
  identity: string;
  role: string;
  embedExpiresIn: number;
}

export class AuroraClient {
  constructor(
    private readonly apiBase: string,
    private readonly apiKey: string,
  ) {}

  async createRoom(): Promise<CreatedRoom> {
    const r = await fetch(`${this.apiBase}/v1/rooms`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ visibility: 'public' }),
    });
    if (!r.ok) throw new Error(`createRoom failed: ${r.status} ${await r.text()}`);
    return (await r.json()) as CreatedRoom;
  }

  async mintJoinToken(roomId: string, identity: string): Promise<JoinToken> {
    const r = await fetch(`${this.apiBase}/v1/rooms/${roomId}/join-token`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ identity, role: 'viewer' }),
    });
    if (!r.ok) throw new Error(`joinToken failed: ${r.status} ${await r.text()}`);
    return (await r.json()) as JoinToken;
  }

  private headers() {
    return {
      'Content-Type': 'application/json',
      'X-API-Key': this.apiKey,
    };
  }
}
