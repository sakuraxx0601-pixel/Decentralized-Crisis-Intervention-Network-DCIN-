/** @format */

import { describe, it, expect, beforeEach } from "vitest";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_SESSION_ID = 101;
const ERR_INVALID_HASH = 102;
const ERR_SESSION_NOT_FOUND = 103;
const ERR_SESSION_INACTIVE = 105;
const ERR_SESSION_ACTIVE = 104;
const ERR_COUNSELOR_NOT_CERTIFIED = 106;
const ERR_USER_NOT_REGISTERED = 107;
const ERR_INVALID_COUNSELOR = 108;

interface Session {
  caller: string;
  counselor: string;
  sessionHash: Buffer;
  startTime: number;
  endTime: number | null;
  status: string;
}

interface Feedback {
  feedbackHash: Buffer;
  submittedBy: string;
  timestamp: number;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

interface ErrorResult {
  ok: false;
  value: number;
}

interface SuccessResult<T> {
  ok: true;
  value: T;
}

class SessionManagementMock {
  state: {
    sessionCounter: number;
    maxSessions: number;
    authorityContract: string | null;
    sessions: Map<number, Session>;
    sessionFeedback: Map<number, Feedback>;
  } = {
    sessionCounter: 0,
    maxSessions: 10000,
    authorityContract: null,
    sessions: new Map(),
    sessionFeedback: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1CALLER";
  userRegistry: Set<string> = new Set(["ST1CALLER", "ST2COUNSELOR"]);
  certifiedCounselors: Set<string> = new Set(["ST2COUNSELOR"]);
  recordStorage: Array<{
    id: number;
    caller: string;
    counselor: string;
    timestamp: number;
  }> = [];
  rewards: Array<{ counselor: string }> = [];

  reset() {
    this.state = {
      sessionCounter: 0,
      maxSessions: 10000,
      authorityContract: null,
      sessions: new Map(),
      sessionFeedback: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1CALLER";
    this.userRegistry = new Set(["ST1CALLER", "ST2COUNSELOR"]);
    this.certifiedCounselors = new Set(["ST2COUNSELOR"]);
    this.recordStorage = [];
    this.rewards = [];
  }

  setAuthorityContract(principal: string): Result<boolean> {
    if (principal === "SP000000000000000000002Q6VF78")
      return { ok: false, value: false };
    if (this.state.authorityContract !== null)
      return { ok: false, value: false };
    this.state.authorityContract = principal;
    return { ok: true, value: true };
  }

  startSession(
    caller: string,
    counselor: string,
    sessionHash: Buffer
  ): ErrorResult | SuccessResult<number> {
    if (this.state.sessionCounter >= this.state.maxSessions)
      return { ok: false, value: ERR_INVALID_SESSION_ID };
    if (sessionHash.length === 0) return { ok: false, value: ERR_INVALID_HASH };
    if (!this.userRegistry.has(caller))
      return { ok: false, value: ERR_USER_NOT_REGISTERED };
    if (!this.certifiedCounselors.has(counselor))
      return { ok: false, value: ERR_COUNSELOR_NOT_CERTIFIED };
    if (caller === counselor)
      return { ok: false, value: ERR_INVALID_COUNSELOR };
    if (!this.state.authorityContract)
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    const id = this.state.sessionCounter;
    this.state.sessions.set(id, {
      caller,
      counselor,
      sessionHash,
      startTime: this.blockHeight,
      endTime: null,
      status: "active",
    });
    this.state.sessionCounter++;
    return { ok: true, value: id };
  }

  endSession(sessionId: number): ErrorResult | SuccessResult<boolean> {
    const session = this.state.sessions.get(sessionId);
    if (!session) return { ok: false, value: ERR_SESSION_NOT_FOUND };
    if (session.status !== "active")
      return { ok: false, value: ERR_SESSION_INACTIVE };
    if (this.caller !== session.caller && this.caller !== session.counselor)
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    this.state.sessions.set(sessionId, {
      ...session,
      endTime: this.blockHeight,
      status: "completed",
    });
    this.recordStorage.push({
      id: sessionId,
      caller: session.caller,
      counselor: session.counselor,
      timestamp: this.blockHeight,
    });
    this.rewards.push({ counselor: session.counselor });
    return { ok: true, value: true };
  }

  submitFeedback(sessionId: number, feedbackHash: Buffer): ErrorResult | SuccessResult<boolean> {
    const session = this.state.sessions.get(sessionId);
    if (!session) return { ok: false, value: ERR_SESSION_NOT_FOUND };
    if (session.status !== "completed")
      return { ok: false, value: ERR_SESSION_ACTIVE };
    if (this.caller !== session.caller)
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (feedbackHash.length === 0)
      return { ok: false, value: ERR_INVALID_HASH };
    this.state.sessionFeedback.set(sessionId, {
      feedbackHash,
      submittedBy: this.caller,
      timestamp: this.blockHeight,
    });
    return { ok: true, value: true };
  }

  getSession(sessionId: number): Session | null {
    return this.state.sessions.get(sessionId) || null;
  }
}

describe("SessionManagement", () => {
  let contract: SessionManagementMock;

  beforeEach(() => {
    contract = new SessionManagementMock();
    contract.reset();
  });

  it("starts a session successfully", () => {
    contract.setAuthorityContract("ST3AUTH");
    const result = contract.startSession(
      "ST1CALLER",
      "ST2COUNSELOR",
      Buffer.from("hash123")
    );
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const session = contract.getSession(0);
    expect(session).toEqual({
      caller: "ST1CALLER",
      counselor: "ST2COUNSELOR",
      sessionHash: Buffer.from("hash123"),
      startTime: 0,
      endTime: null,
      status: "active",
    });
  });

  it("rejects session start without authority contract", () => {
    const result = contract.startSession(
      "ST1CALLER",
      "ST2COUNSELOR",
      Buffer.from("hash123")
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("rejects session start with unregistered user", () => {
    contract.setAuthorityContract("ST3AUTH");
    contract.userRegistry = new Set();
    const result = contract.startSession(
      "ST1CALLER",
      "ST2COUNSELOR",
      Buffer.from("hash123")
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_USER_NOT_REGISTERED);
  });

  it("rejects session start with uncertified counselor", () => {
    contract.setAuthorityContract("ST3AUTH");
    contract.certifiedCounselors = new Set();
    const result = contract.startSession(
      "ST1CALLER",
      "ST2COUNSELOR",
      Buffer.from("hash123")
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_COUNSELOR_NOT_CERTIFIED);
  });

  it("rejects session start with invalid hash", () => {
    contract.setAuthorityContract("ST3AUTH");
    const result = contract.startSession(
      "ST1CALLER",
      "ST2COUNSELOR",
      Buffer.from("")
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_HASH);
  });

  it("ends a session successfully", () => {
    contract.setAuthorityContract("ST3AUTH");
    contract.startSession("ST1CALLER", "ST2COUNSELOR", Buffer.from("hash123"));
    const result = contract.endSession(0);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const session = contract.getSession(0);
    expect(session?.status).toBe("completed");
    expect(session?.endTime).toBe(0);
    expect(contract.recordStorage).toEqual([
      { id: 0, caller: "ST1CALLER", counselor: "ST2COUNSELOR", timestamp: 0 },
    ]);
    expect(contract.rewards).toEqual([{ counselor: "ST2COUNSELOR" }]);
  });

  it("rejects end session for non-existent session", () => {
    contract.setAuthorityContract("ST3AUTH");
    const result = contract.endSession(99);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_SESSION_NOT_FOUND);
  });

  it("rejects end session by unauthorized caller", () => {
    contract.setAuthorityContract("ST3AUTH");
    contract.startSession("ST1CALLER", "ST2COUNSELOR", Buffer.from("hash123"));
    contract.caller = "ST3FAKE";
    const result = contract.endSession(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("submits feedback successfully", () => {
    contract.setAuthorityContract("ST3AUTH");
    contract.startSession("ST1CALLER", "ST2COUNSELOR", Buffer.from("hash123"));
    contract.endSession(0);
    const result = contract.submitFeedback(0, Buffer.from("feedback123"));
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.sessionFeedback.get(0)).toEqual({
      feedbackHash: Buffer.from("feedback123"),
      submittedBy: "ST1CALLER",
      timestamp: 0,
    });
  });

  it("rejects feedback for active session", () => {
    contract.setAuthorityContract("ST3AUTH");
    contract.startSession("ST1CALLER", "ST2COUNSELOR", Buffer.from("hash123"));
    const result = contract.submitFeedback(0, Buffer.from("feedback123"));
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_SESSION_ACTIVE);
  });

  it("rejects feedback by non-caller", () => {
    contract.setAuthorityContract("ST3AUTH");
    contract.startSession("ST1CALLER", "ST2COUNSELOR", Buffer.from("hash123"));
    contract.endSession(0);
    contract.caller = "ST3FAKE";
    const result = contract.submitFeedback(0, Buffer.from("feedback123"));
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });
});
