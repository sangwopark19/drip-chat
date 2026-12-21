import { attachDatabasePool } from "@vercel/functions";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type PoolClient, type PoolConfig } from "pg";
import * as schema from "./schema";

function positiveInteger(raw: string | undefined, fallback: number) {
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
}

/** SQL·파라미터·주소를 로그에 남기지 않는다. */
export function databaseErrorKind(error: unknown) {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  if (!(cause instanceof Error)) return "unknown";
  if ("code" in cause && typeof cause.code === "string" && /^[A-Z0-9_]{5,24}$/.test(cause.code)) return cause.code;
  if (/^Connection terminated unexpectedly|^Client has encountered a connection error/.test(cause.message)) return "disconnected";
  if (cause.message === "Query read timeout") return "query_timeout";
  if (/timeout exceeded when trying to connect|connection timeout/i.test(cause.message)) return "connect_timeout";
  return "unknown";
}

type PoolLimits = Pick<PoolConfig, "max" | "connectionTimeoutMillis" | "query_timeout" | "idleTimeoutMillis">;

type VerifiedConnection = { connectionString: string; ssl: { ca: string; rejectUnauthorized: true; servername: string } };

export function createPostgresDb(connection: string | VerifiedConnection, options: PoolLimits = {}) {
  // Supavisor 트랜잭션 모드. 이름 있는 prepared statement와 파이프라이닝을 쓰지 않는다.
  // pg-pool은 만료된 대기자를 큐에서 제거하고 pool.query 오류 시 해당 연결을 폐기한다.
  const pool = new Pool({
    ...(typeof connection === "string" ? { connectionString: connection } : connection),
    pipeline: false,
    max: positiveInteger(process.env.DATABASE_POOL_MAX, 5),
    idleTimeoutMillis: positiveInteger(process.env.DATABASE_IDLE_TIMEOUT, 5) * 1000,
    connectionTimeoutMillis: 5_000,
    query_timeout: 15_000,
    ...options,
  });
  const report = (phase: string, error: unknown) => console.error("[db]", {
    phase, kind: databaseErrorKind(error), total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount,
  });
  pool.on("error", (error) => report("idle", error));
  pool.on("release", (error) => {
    if (error instanceof Error) report("query", error);
  });
  attachDatabasePool(pool);

  const db = drizzle(pool, { schema });
  const sessions = new WeakMap<PoolClient, NodePgDatabase<typeof schema>>();
  // Drizzle 0.45의 풀 트랜잭션은 BEGIN이 try/finally 밖에 있다. BEGIN 전부터 직접 빌려서
  // 연결 단절·BEGIN 실패·ROLLBACK 응답 유실에도 딱 한 번 반납한다. 중첩은 Drizzle의 savepoint를 쓴다.
  db.transaction = async (work, config) => {
    const client = await pool.connect().catch((error) => {
      report("acquire", error);
      throw error;
    });
    const disconnected = (error: Error) => report("transaction_socket", error);
    client.on("error", disconnected);
    let phase = "begin";
    let stalled: unknown;
    try {
      const session = sessions.get(client) ?? drizzle(client, { schema });
      sessions.set(client, session);
      return await session.transaction(async (tx) => {
        phase = "transaction";
        const value = await work(tx).catch((error) => {
          // pg의 읽기 제한은 대기만 끝낸다. 응답이 없는 연결에 Drizzle이 ROLLBACK까지
          // 대기하지 않도록 소켓을 끊는다. 미커밋 변경은 DB가 취소하며 작업을 재시도하지 않는다.
          if (databaseErrorKind(error) === "query_timeout") {
            stalled = error;
            void client.end();
          }
          throw error;
        });
        // PostgreSQL은 실패한 트랜잭션의 COMMIT에도 ROLLBACK으로 정상 응답할 수 있다.
        if (client.getTransactionStatus() !== "T") throw new Error("Transaction is not active");
        phase = "commit";
        return value;
      }, config);
    } catch (error) {
      const failure = stalled ?? error;
      if (phase !== "transaction" || databaseErrorKind(failure) !== "unknown") report(phase, failure);
      throw failure;
    } finally {
      client.off("error", disconnected);
      // BEGIN이 확인되고 COMMIT 또는 ROLLBACK 후 대기(I) 상태인 연결만 다시 쓴다.
      client.release(phase === "begin" || !!stalled || client.getTransactionStatus() !== "I");
    }
  };
  return { db, pool };
}
