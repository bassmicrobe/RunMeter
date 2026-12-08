# Mac版・メニューバー・ウィジェット・Gemini／Genspark Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gemini（Antigravity）とGensparkの残量をWeb画面・Mac／Windowsの常駐メニュー・macOSウィジェットに表示し、Mac版を署名・公証して配れる状態にする。

**Architecture:** Local Relayに公式CLIを実行するadapterを2つ足し、既存の`ProviderSnapshot`で返す。Desktopは同じRelayのsnapshotを要約して、常駐メニューとApp GroupのJSONに出す。ウィジェットはそのJSONを読むだけのWidgetKit拡張。

**Tech Stack:** Node.js 24 / TypeScript（Relay）、Next.js・React（Web）、Electron + Electron Forge（Desktop）、Swift・WidgetKit（ウィジェット）

**Spec:** `docs/superpowers/specs/2026-12-09-mac-menubar-widget-providers-design.md`

## Global Constraints

- 資格情報は読まない・保存しない。公式CLI（`agy`、`gsk`）を実行するだけ。`gsk me`はプラン名と残高以外を捨てる。CLIの生の出力をログに書かない。
- 取得できない値を0%や満タンに見せない。
- サービスIDは`antigravity`（表示名`Gemini（Antigravity）`）と`genspark`（表示名`Genspark`）。
- 自動の取り直しは5分間隔まで。手動更新はすぐ取り直す。
- `desktop-preferences.json`の`version`は`1`のまま。
- ウィジェットはmacOS 14以降、小と中。ネットワーク通信をしない。
- 公開リポジトリ。署名ID・公証の認証情報・手元のパス・メールアドレスをコミットしない。`node scripts/check-public-data.mjs`が`findings: 0`であること。
- **手元で自動テスト・型検査・lint・本番ビルドを流さない。** PRのCIで確かめる。手元で確かめるのは画面・メニュー・ウィジェットの見た目、署名アプリの起動、ログイン済みCLIからの取得だけ。依頼者のCLIはログアウトしない。
- テストは新しい振る舞い1つにつき1件。
- **マージ・デプロイ・Appleへの送信・リリース公開は、依頼者の指示があるまでしない。**
- READMEのコミット・プッシュの前に、`~/.claude/docs/readme-decoration.md`に従い、GitHubと同じ見た目のプレビューを依頼者に見せる。
- 手元でアプリを起動するときは`--no-auto-start`を付ける（依頼者のMacに自動起動を登録しない）。
- コミットの末尾に、作業セッションが指定するCo-Authored-By行を付ける。

## Review Focus

1. CLIの出力形式が変わった・行が欠けた → 「取得できません」。0%や100%にしない（Task 3・4）。
2. リセット日時を過ぎた古い値（Claudeは次の通知まで更新されない） → 常駐メニューとウィジェットは「更新待ち」（Task 6）。
3. Gensparkの認証を途中で放置・接続を何度も押す → `gsk login`は同時に1つ。切断・終了で止める（Task 4）。
4. CLIが応答しない（未ログインの`agy`が入力待ちなど） → 25秒で打ち切り、重ねて起動しない（Task 3）。
5. v0.1.0の設定ファイル（`menuBarSource`なし） → 「ログイン時に起動」の選択を保つ（Task 6）。

## ブランチとPR

| PR | ブランチ（土台） | タスク |
|---|---|---|
| #5（既存） | `feat/macos-desktop-and-manual`（main） | 1 |
| 依存の最新化 | `chore/update-dependencies`（#5） | 2 |
| 新サービス | `feat/antigravity-genspark`（依存） | 3・4・5 |
| 常駐・ウィジェット・配布 | `feat/menubar-widget-release`（新サービス） | 6・7・8・9 |

---

### Task 1: PR #5の衝突を解消する

**Files:** Modify: `README.md`（衝突解消のみ）

- [ ] `git merge origin/main`し、`README.md`はmainの新しい構成を土台に、#5が足したMac版と使い方マニュアルの内容を移す。依存更新の記録は`docs/DEPENDENCY_UPDATES.md`（main）に任せる。
- [ ] READMEのプレビューを依頼者に見せる。
- [ ] コミットしてプッシュし、`gh pr checks 5 --watch`がすべて成功することを確かめる。PR本文の「未署名」「未公開」の記述は変えない（Task 8で変える）。

### Task 2: 依存を最新にする

**Files:** Modify: `package.json`・`package-lock.json`・`desktop/package.json`・`desktop/package-lock.json`・`desktop/scripts/prepare-bridge-runtime.mjs`・`.github/workflows/*.yml`・`THIRD_PARTY_NOTICES.txt`・`public/licenses/*`・`docs/DEPENDENCY_UPDATES.md`・`README.md`

- [ ] `~/.claude/docs/notion-project-pages.md`と`docs/DEPENDENCY_UPDATES.md`を読む。
- [ ] ルートと`desktop`の直接依存、`overrides`の固定、同梱Node.js（`node-win-x64`とMac用アーカイブの版・SHA-256を同じ版に）、CIの`actions/*`のコミット固定を最新にする。`@types/node`は24系の最新。
- [ ] メジャー更新（Electron 45、Forge 8、`@electron/fuses` 2、ESLint 10）は、各移行ガイドとpeer dependencyを確かめてから上げる。上げられないものは版を残し、理由を`docs/DEPENDENCY_UPDATES.md`に書く。
- [ ] `npm run licenses:generate`で表記を作り直す。READMEの版を合わせる（プレビューを見せる）。
- [ ] PRを作り（base：#5のブランチ）、CIの失敗を直してすべて成功させる。

### Task 3: CLI実行の共通部分とAntigravity adapter

**Files:**
- Create: `relay/adapters/cli-runner.ts`、`relay/adapters/cli-usage.ts`、`relay/adapters/antigravity.ts`
- Modify: `relay/core/types.ts`（`UsageWindow`に`remaining?: number`）
- Test: `relay/tests/cli-usage.test.ts`

**Interfaces (Produces):**

```ts
// cli-runner.ts
export interface CliResult { code: number | null; stdout: string; stderr: string }
export type RunCli = (args: string[], options?: { timeoutMs?: number }) => Promise<CliResult>; // 未導入は code "ENOENT" のErrorでreject
export function createCliRunner(command: "agy" | "gsk", options?: { windowsNodeScript?: string[] }): RunCli;
// cli-usage.ts
export type CliUsageResult =
  | { kind: "ok"; windows: UsageWindow[]; planType?: string }
  | { kind: "not-installed" } | { kind: "signed-out" } | { kind: "unavailable" };
export class CliUsageAdapter implements ProviderAdapter {
  constructor(store: RelayStore, options: {
    id: "antigravity" | "genspark"; displayName: string;
    read(): Promise<CliUsageResult>;
    signIn(): Promise<ProviderConnectAction>;
    cancelSignIn?(): void;
    installHint: string;
    now?: () => number;
  });
}
// antigravity.ts
export function parseAntigravityUsage(stdout: string): UsageWindow[]; // 両方の枠がそろわなければ []
export function createAntigravityAdapter(store: RelayStore, run?: RunCli): CliUsageAdapter;
```

決まっている値：
- `createCliRunner`は`shell: false`、既定の打ち切り25秒、作業ディレクトリはOSの一時フォルダー、標準入力は閉じる。Windowsは`codex-app-server-client.ts`の`resolveWindowsCodexInvocation`と同じく、`.exe`か、`.cmd`の隣の`node_modules/<windowsNodeScript>`を`node`で起動する。
- `CliUsageAdapter`：`metadata`は`{ attached, planType? }`だけ。接続中の`getStatus`は5分キャッシュ、`status: "connecting"`の間は毎回（実行中があれば相乗り、前回から5秒未満は再実行しない）。`refresh`はキャッシュを無視。切断後に返った結果は捨てる（`CodexAdapter`の`generation`と同じ）。
- 接続：`ok`→`connected`。`signed-out`→`connecting`のsnapshotと`action-required`（`signIn()`）。`not-installed`→`unsupported`（`installHint`）。
- 取り直しに失敗：前回の枠があれば`degraded`で前回の`updatedAt`を保つ。無ければ`error`、`windows: []`。
- `agy -p /usage --print-timeout 20s`のタブ区切り4列。1列目が`Gemini Models`の行だけ読む。`Five Hour Limit Remaining`→`{ id: "gemini:5h", label: "5時間枠" }`、`Weekly Limit Remaining`→`{ id: "gemini:weekly", label: "週の枠" }`の順。`usedPercent = 100 - 残り`。1970年以前・不正な時刻は`resetsAt: null`。
- 枠が読めないとき、出力に`/log ?in|sign ?in|authenticat/i`があれば`signed-out`、なければ`unavailable`。
- 案内：`signIn()`は`{ type: "instructions", title: "Antigravityにログイン", steps: ["ターミナルで agy を起動し、画面の案内に従ってGoogleアカウントでログインします"], command: "agy" }`。`installHint`は`Antigravity CLI（agy）が見つかりません。インストールしてから、RunMeterを再起動してください。`

- [ ] テストを書く：

```ts
test("Antigravity usage maps Gemini rows to used percent and never invents missing windows", () => {
  const rows = "Gemini Models\tWeekly Limit Remaining\t79%\t2026-12-13T04:36:10Z\n" +
    "Gemini Models\tFive Hour Limit Remaining\t94%\t1970-01-01T00:00:00Z\n" +
    "Claude and GPT models\tWeekly Limit Remaining\t100%\t1970-01-01T00:00:00Z\n";
  assert.deepEqual(parseAntigravityUsage(rows).map((w) => [w.id, w.usedPercent, w.resetsAt]),
    [["gemini:5h", 6, null], ["gemini:weekly", 21, "2026-12-13T04:36:10.000Z"]]);
  assert.deepEqual(parseAntigravityUsage(rows.split("\n")[0]), []);
});

test("a CLI provider reads only after connect, shares one running read and keeps old values on failure", async () => { /* read()を数える偽物とRelayStore(":memory:")で：接続前のgetStatusは0回／connect後に並行refresh2回で1回だけ増える／unavailableに変えたrefreshでstatus "degraded"と前回の枠 */ });
```

- [ ] 実装し、コミットする。

### Task 4: Genspark adapter

**Files:**
- Create: `relay/adapters/genspark.ts`
- Test: `relay/tests/genspark.test.ts`

**Interfaces:**
- Consumes: Task 3の`RunCli`・`createCliRunner`・`CliUsageAdapter`
- Produces: `parseGensparkAccount(stdout: string): { balance: number; planType?: string } | null`、`createGensparkAdapter(store: RelayStore, options?: { run?: RunCli; startLogin?: () => Promise<{ url: string; cancel(): void }> }): CliUsageAdapter`

決まっている値：
- `gsk me`の標準出力は`{"status","message","data":{"plan_display","credit_balance",...}}`。`credit_balance`が0以上の有限の数でなければ`null`。`planType`は`plan_display`を40文字まで。
- 枠：`{ id: "genspark:credits", label: "残りクレジット", usedPercent: null, resetsAt: null, source: "provider", estimated: false, remaining: balance, unit: "credits" }`
- 未ログイン：終了コードが0以外で、標準エラーに`/API key|401|unauthori[sz]ed/i`。
- ログイン：`gsk login --no-open`を起動し、出力（標準エラー）の`/Login URL:\s*(https:\/\/www\.genspark\.ai\/\S+)/`を取る。10秒で取れなければ失敗。プロセスは最長600秒残し、同時に1つ（実行中なら同じURLを返す）。切断・`dispose`で止める。返す案内は`{ type: "open-url", url, label: "Gensparkで認証" }`。
- Windows：`windowsNodeScript: ["@genspark", "cli", "dist", "index.js"]`
- 案内：`installHint`は`Genspark CLI（gsk）が見つかりません。npm install -g @genspark/cli を実行してから、RunMeterを再起動してください。`

- [ ] テストを書く：

```ts
test("Genspark keeps only plan and balance", async () => {
  const stdout = JSON.stringify({ status: "ok", data: { email: "dummy-email-field", name: "n", cogen_id: "c", plan_display: "Plus", credit_balance: 9234 } });
  assert.deepEqual(parseGensparkAccount(stdout), { balance: 9234, planType: "Plus" });
  assert.equal(parseGensparkAccount('{"data":{}}'), null);
});

test("Genspark sign-in starts one login and stops it on disconnect", async () => { /* runは未ログインを返し、startLoginは回数とcancelを記録。connect2回→startLogin1回、action.type "open-url"。disconnect→cancel1回 */ });
```

- [ ] 実装し、コミットする。

### Task 5: 4サービスを登録し、Web画面に出す

**Files:**
- Modify: `relay/server.ts`（登録）、`relay/index.ts`（export）、`relay/core/dashboard.ts`（`DEFAULT_PROVIDERS`に2つ追加）、`desktop/navigation-policy.ts`（`https://www.genspark.ai`と`https://antigravity.google`）
- Modify: `src/lib/{runmeter-types,validate-dashboard-snapshot,relay-client,disconnected-dashboard,provider-console-links}.ts`、`src/components/runmeter/{provider-usage-overview,provider-connection-control,status-pill,privacy-notice,dashboard,history-section}.tsx`
- Test: `tests/`の既存Playwright構成に1件、`relay/tests/http-server.test.ts`の期待値

**Interfaces:**
- Consumes: `createAntigravityAdapter(store)`、`createGensparkAdapter(store)`
- Produces: `PROVIDER_IDS = ["codex","claude","gemini","antigravity","genspark"]`、`ProviderUsageWindow.remaining?: number`、`withAllProviders(snapshot: DashboardSnapshot): DashboardSnapshot`（足りない表示対象を未接続で足し、順番は codex・claude・antigravity・genspark）

決まっている値：
- `relay-client.ts`の`normalizeHealth`・`normalizeProviderSnapshot`の固定のID一覧は`PROVIDER_IDS`にする。`remaining`は0以上の数だけ許可（`validate-dashboard-snapshot.ts`も）。
- カード：`usedPercent === null`で`remaining`があれば、見出し「残り」、数字は桁区切り、単位「クレジット」。進捗バーの場所は「割合の表示はありません」。
- 接続画面：Relayの`health().providers`に無いサービスは接続ボタンを出さず、「お使いのアプリはまだ対応していません。RunMeterの新しい版を入れてください。」
- 接続の説明：antigravity「Antigravity CLIのGeminiの利用枠を読み取ります。ログイン情報はRunMeterに入力しません。」／genspark「Genspark CLIから残りクレジットを読み取ります。メールアドレスや氏名は保存しません。」
- 公式画面のリンク：`https://antigravity.google/`、`https://www.genspark.ai/`
- 日別トークンの表（`history-section.tsx`）は、データの無いサービスの行を出さない。

- [ ] テストを足す（Playwright、既存の偽Relayの形に合わせる）：2サービスだけのsnapshotでも4枚のカードが出て、`remaining: 9234`のsnapshotで`9,234`が表示される。
- [ ] 実装し、コミットする。
- [ ] 手元で一度だけ：開発サーバーとRelayを起動し、ログイン済みの`agy`・`gsk`で接続して表示を見る（スクリーンショットを残す）。`GSK_CONFIG`に存在しないファイルを指したRelayで、Gensparkの認証ページのリンクが出ることを見る（承認はしない）。
- [ ] PRを作り、CIを成功させる。

### Task 6: 常駐メニューとメニューバーの数字

**Files:**
- Create: `desktop/usage-summary.ts`、`desktop/preferences.ts`
- Modify: `desktop/main.ts`、`desktop/forge.config.cjs`（`ignore`に新しい`.ts`）、`desktop/tsconfig.json`（必要なら）
- Test: `desktop/tests/usage-summary.test.ts`

**Interfaces (Produces):**

```ts
export type UsageProviderId = "codex" | "claude" | "antigravity" | "genspark";
export type MenuBarSource = "none" | "lowest" | UsageProviderId;
export interface ProviderUsageLine {
  id: UsageProviderId; name: string; // "Codex" "Claude" "Gemini" "Genspark"
  state: "ok" | "waiting" | "unavailable"; stale: boolean;
  remainingPercent: number | null; remainingCredits: number | null;
  windowLabel: string | null; resetsAt: string | null; updatedAt: string | null;
}
export function summarizeUsage(snapshots: ProviderSnapshot[], now: Date): ProviderUsageLine[]; // 接続中（disconnected以外）だけ
export function menuLineText(line: ProviderUsageLine): string;
export function menuBarTitle(lines: ProviderUsageLine[], source: MenuBarSource): string;
export interface DesktopPreferences { version: 1; openAtLogin: boolean; menuBarSource?: MenuBarSource }
export function parsePreferences(raw: string): DesktopPreferences | null; // 知らないmenuBarSourceは省く
```

決まっている値：
- 枠が複数なら、`resetsAt`が未来か無い枠のうち、残りが最小の枠。すべて`resetsAt <= now`なら`state: "waiting"`（数字を出さない）。割合もクレジットも無ければ`unavailable`。`degraded`・`error`で値があれば`stale: true`。
- 行：`Codex　残り62%（5時間枠）`／`Genspark　残り9,234クレジット`／`Claude　更新待ち`／`Gemini　取得できません`。`stale`は末尾に`・前回取得`。
- アイコン横：`none`は空。`lowest`は割合のある中で最小（Gensparkは対象外）の`<名前> 62%`。Gensparkを選んだら`Genspark 9.2k`。値が無ければ空。
- サブメニュー「メニューバーの表示」はMacだけ：なし／残りが最も少ないもの／Codex／Claude／Gemini／Genspark（ラジオ）。既定は`none`。
- 行はメニューの先頭（Windowsも同じ）。クリックで画面を開く。接続中が無ければ行を出さない。
- 起動の直後と5分ごとに、4サービスの`adapter.getStatus()`を呼んでメニューと数字を作り直す。`relay === null`（別のRelayが動作中）なら行を出さない。
- 設定の保存は読んだ値に上書きする形にし、`openAtLogin`と`menuBarSource`を互いに消さない。

- [ ] テストを書く：

```ts
test("the summary shows the tightest live window and never a reset-expired value", () => {
  // codex: 5時間枠 used 38（未来）と週の枠 used 20 → remainingPercent 62, windowLabel "5時間枠"
  // claude: 全枠の resetsAt が過去 → state "waiting", remainingPercent null
  // genspark: remaining 9234 → menuBarTitle(lines,"lowest") は "Codex 62%"、(lines,"genspark") は "Genspark 9.2k"
});
test("v0.1.0 preferences keep the login choice", () => {
  assert.deepEqual(parsePreferences('{"version":1,"openAtLogin":false}'), { version: 1, openAtLogin: false });
});
```

- [ ] 実装し、コミットする。
- [ ] 手元で一度だけ：`--no-auto-start`で起動してメニューと数字を見る。

### Task 7: macOSウィジェット（最初に試作）

**Files:**
- Create: `desktop/widget/RunMeterWidget.swift`、`desktop/widget/Info.plist`、`desktop/widget/widget.entitlements.plist`、`desktop/scripts/build-widget.mjs`、`desktop/widget-data.ts`
- Modify: `desktop/forge.config.cjs`、`desktop/main.ts`、`desktop/package.json`、`.github/workflows/security-dependencies.yml`（macOSでウィジェットをコンパイル）
- Test: `desktop/tests/widget-data.test.ts`

**Interfaces:**
- Consumes: `ProviderUsageLine[]`
- Produces: `widgetPayload(lines: ProviderUsageLine[], now: Date): { version: 1; generatedAt: string; providers: ProviderUsageLine[] }`、`writeWidgetData(appGroup: string, payload): void`（`~/Library/Group Containers/<appGroup>/widget.json`へ原子的に書く）、`buildWidget({ outputDirectory, appGroup }): string`（`.appex`のパス）

決まっている値：
- 拡張のBundle ID `jp.cybereye-tech.runmeter.widget`、App Group `<TEAMID>.jp.cybereye-tech.runmeter`（`<TEAMID>`は`RUNMETER_MAC_TEAM_ID`）、対象`arm64-apple-macos14.0`、`systemSmall`と`systemMedium`、更新は15分後。
- 拡張の権限：`com.apple.security.app-sandbox`と`application-groups`だけ。
- アプリは、Resourcesの`widget-config.json`（`{ "appGroup": "..." }`、署名ビルドだけが作る）があるときだけ書く。
- 表示：行の内容はTask 6の`menuLineText`と同じ意味。中はリセット日時と取得日時、小は最大3サービス。データが無ければ「RunMeterを起動してください」。

- [ ] **試作**：固定の値を出すだけの拡張を作り、手元のDeveloper IDで署名して「アプリケーション」に置き、`pluginkit -m -p com.apple.widgetkit-extension`に出ること、ウィジェット一覧から置けること、App GroupのJSONを読めること（権限の確認画面が出ないこと）を確かめる。**できなければここで止めて依頼者に相談する。**
- [ ] テストを書く：`widgetPayload`が行の項目以外（メールなど）を含まないこと（キーの一覧を固定）。
- [ ] 本実装し、コミットする。手元で小・中を置いて見る。

### Task 8: Macの署名・公証と、Windowsのプレビュー版

**Files:**
- Create: `desktop/scripts/make-signed-mac.mjs`、`desktop/widget/app.entitlements.plist`、`.github/workflows/windows-preview-build.yml`、`docs/MAC_SIGNING.md`、`docs/releases/v0.2.0.md`
- Modify: `desktop/forge.config.cjs`、`package.json`・`desktop/package.json`・`relay/package.json`（版`0.2.0`）、`.github/workflows/security-dependencies.yml`（Windowsで未ログインの`gsk`を起動する確認）

**Interfaces:**
- Consumes: `buildWidget`
- Produces: `npm run desktop:make:mac:signed`（環境変数`RUNMETER_MAC_SIGN_IDENTITY`・`RUNMETER_MAC_TEAM_ID`、公証するときだけ`RUNMETER_NOTARY_PROFILE`）

決まっている値：
- 署名は`osxSign`（内側から順、hardened runtime）。拡張には拡張の権限、本体にはJITとApp Groupの権限。同梱の`bridge/node`はNode.js公式の署名のまま対象外。
- 環境変数が無いビルドは今と同じアドホック署名で、ウィジェットを入れない。
- 署名ビルドの確認：`codesign --verify --deep --strict`、公証したら`spctl -a -vv`と`xcrun stapler validate`。
- Windowsのワークフローは手動実行。`npm run desktop:make`の成果物（Setup・nupkg・RELEASES・SHA256）をartifactに保存する。公開はしない。
- Windows CIの確認：`@genspark/cli@1.16.3`を入れ、空の`GSK_CONFIG`で`createCliRunner("gsk", ...)(["me"])`が起動し、未ログインと判定されること。

- [ ] 実装し、署名ビルドを手元で一度作って起動を確かめる（公証なし）。
- [ ] `docs/MAC_SIGNING.md`に、依頼者が行う`xcrun notarytool store-credentials <プロファイル名>`の手順を書く。
- [ ] **依頼者に確認**してから公証し、`spctl`と`stapler`で確かめる。

### Task 9: 文書とNotion

**Files:** Modify: `README.md`、`desktop/README.md`、`relay/README.md`、`src/app/guide/page.tsx`、`docs/releases/v0.2.0.md`。Notion、`~/.claude/docs/notion-project-pages.md`

- [ ] 対応サービス、CLIの準備、メニューバー、ウィジェット、Mac版の署名、版を文書と`/guide`に反映する。Windows実機とAntigravity未ログインは未検証と書く。READMEはプレビューを見せてからコミットする。
- [ ] PRを作り、CIを成功させる。
- [ ] Notionに「RunMeter のプロジェクト構成と依存パッケージ」を、他のプロジェクトのページ（`notion-project-pages.md`の表）を参考に、ワークスペース直下の非公開ページで作る：構成・公開URL・仕様と決定事項・直接依存の版（本番と更新待ちの列）・更新待ちのPR。版はlockfileから集める。表に1行足す。

### 依頼者の指示を受けてから

マージ（Web画面の反映が先）→ Windowsのプレビュー版ビルド → リリース公開 → Notionの「本番」列の更新。
