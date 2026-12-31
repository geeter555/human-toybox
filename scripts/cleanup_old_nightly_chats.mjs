/**
 * HUMAN TOYBOX 夜間QA完了済みチャット＆不要会話の自動アーカイブスクリプト
 *
 * 動作仕様（安全最優先）：
 * 1. Antigravity Language Server の ConversationService/ListConversations を照会。
 * 2. 以下の条件を満たす「保護対象」は絶対にアーカイブしない：
 *    - 自分自身（ANTIGRAVITY_CONVERSATION_ID）または実行中（runState !== 'RUN_STATE_IDLE'）
 *    - ピン留め（pinned）またはスター（starred）付き
 *    - タイトル／サマリーが夜間自動巡回・旧朝10時レポート等に該当せず、かつ直近7日以内に更新された通常開発チャット
 * 3. 以下に該当する完了済み（IDLE）会話を自動で archived: true にし、左サイドバーを常にスッキリ保つ：
 *    - 新チャットへ引き継ぎ完了済みの旧チャット（タイトル先頭 `[引継済]` または `handed-off` タグ付き）
 *    - 夜間自動巡回・朝レポート系の完了済みチャット（タイトル/サマリーが Nightly QA / 夜間QA / 夜間定期作業 等）
 *    - 7日以上更新がなく、ピン・スターも付いていない未使用の不要会話
 */

const LS_ADDR = process.env.ANTIGRAVITY_LS_ADDRESS || 'localhost:5387';
const CSRF = process.env.ANTIGRAVITY_CSRF_TOKEN || '';
const SELF_ID = process.env.ANTIGRAVITY_CONVERSATION_ID || '';
const DRY_RUN = process.argv.includes('--dry-run');
const STALE_DAYS = 7;

const NIGHTLY_PATTERNS = [
  /nightly\s*qa/i,
  /human\s*toybox.*nightly/i,
  /夜間(品質保証|qa|巡回|バランス|定期作業)/i,
  /日次アクセス解析.*夜間/i,
  /朝10時レポート/i,
  /balance\s*(verification|audit)/i
];

async function callConversationApi(method, body) {
  const url = `http://${LS_ADDR}/product.v1.ConversationService/${method}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Connect-Protocol-Version': '1',
      'x-antigravity-csrf-token': CSRF
    },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`${method} HTTP ${res.status}: ${txt.slice(0, 200)}`);
  }
  return res.json();
}

async function main() {
  if (!CSRF) {
    console.log('[cleanup_chats] ANTIGRAVITY_CSRF_TOKEN が未設定のためスキップしました。');
    return;
  }

  const all = [];
  let pageToken = '';
  for (let page = 0; page < 10; page++) {
    const req = { pageSize: 100, includeArchived: false };
    if (pageToken) req.pageToken = pageToken;
    const data = await callConversationApi('ListConversations', req);
    const list = Array.isArray(data?.conversations) ? data.conversations : [];
    all.push(...list);
    if (!data?.nextPageToken) break;
    pageToken = data.nextPageToken;
  }

  const nowMs = Date.now();
  const staleThresholdMs = STALE_DAYS * 24 * 60 * 60 * 1000;
  let archivedCount = 0;
  let skippedCount = 0;

  for (const conv of all) {
    const id = conv?.id || '';
    const title = String(conv?.annotations?.title || conv?.state?.summary || '').trim();
    const runState = conv?.state?.runState || '';
    const pinned = Boolean(conv?.annotations?.pinned);
    const starred = Boolean(conv?.annotations?.starred);
    const updateMs = conv?.state?.updateTime ? Date.parse(conv.state.updateTime) : nowMs;
    const ageMs = Math.max(0, nowMs - (Number.isFinite(updateMs) ? updateMs : nowMs));

    const tags = [
      ...(Array.isArray(conv?.annotations?.tags) ? conv.annotations.tags : []),
      ...(Array.isArray(conv?.metadata?.tags) ? conv.metadata.tags : [])
    ];

    // 安全保護：自分自身・実行中・ピン/スター付きは絶対に触らない
    if (!id || id === SELF_ID || runState !== 'RUN_STATE_IDLE' || pinned || starred) {
      skippedCount++;
      continue;
    }

    const isHandedOff = /^\[引継済\]/.test(title) || tags.includes('handed-off');
    const isNightly = NIGHTLY_PATTERNS.some((re) => re.test(title));
    const isStaleUnused = ageMs >= staleThresholdMs;

    if (!isHandedOff && !isNightly && !isStaleUnused) {
      skippedCount++;
      continue;
    }

    const reason = isHandedOff
      ? '新チャットへ引き継ぎ済み'
      : isNightly
        ? '完了済み夜間QA/レポート'
        : `${STALE_DAYS}日以上未使用`;
    if (DRY_RUN) {
      console.log(`[cleanup_chats][DRY-RUN] archive target: ${id} (${reason}) | ${title}`);
      archivedCount++;
      continue;
    }

    await callConversationApi('UpdateConversation', {
      conversationId: id,
      annotations: { archived: true }
    });
    console.log(`[cleanup_chats] Archived: ${id} (${reason}) | ${title}`);
    archivedCount++;
  }

  console.log(`[cleanup_chats] 完了: アーカイブ=${archivedCount}件 / 保護・維持=${skippedCount}件`);
}

main().catch((err) => {
  console.warn('[cleanup_chats] 警告（続行可能）:', err?.message || err);
  process.exitCode = 0; // 夜間QA本体の実行は妨げない
});
