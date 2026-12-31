# FSUIPC MCP

An unofficial local stdio MCP server for Microsoft Flight Simulator. Read ownship data, review locally recorded flights and optionally change one simulator setting at a time. For simulation only. Install FSUIPC7 and its WebSocket Server separately. This project has no vendor affiliation.

Microsoft Flight Simulator向けの非公式ローカルstdio MCPサーバーです。自機の状態取得、ローカルに記録した飛行の振り返り、任意で有効にできる1項目ずつのシミュレーター操作に対応します。シミュレーション専用です。FSUIPC7とWebSocket Serverは別途導入してください。各製品の提供元とは独立したプロジェクトです。

**First recorder setup starts automatic recording and registers Windows login startup.** For live use only, skip setup or use `setup --disable` from the start. Simulator controls are off by default.

**初回のレコーダーセットアップで自動記録が始まり、Windowsではログイン時の起動も登録されます。** ライブ専用ならセットアップを省略するか、初回から`setup --disable`を指定してください。シミュレーター操作は既定で無効です。

## Installation / 導入

Use Node.js 22.16 or later with built-in SQLite and npm. Download [fsuipc-mcp-0.1.2.tgz](https://github.com/kemintas-com/fsuipc-mcp/releases/download/v0.1.2/fsuipc-mcp-0.1.2.tgz) to a permanent local folder and compare the SHA-256 with the [release notes](https://github.com/kemintas-com/fsuipc-mcp/releases/tag/v0.1.2). Run in PowerShell there. Installation alone starts nothing.

組み込みSQLiteが使えるNode.js 22.16以上とnpmが必要です。上のリンクからtgzを移動しないローカルフォルダーに保存し、SHA-256をリリースノートと照合します。そのフォルダーでPowerShellを使って以下を実行します。インストールだけでは起動しません。

```powershell
Get-FileHash .\fsuipc-mcp-0.1.2.tgz -Algorithm SHA256
npm install --ignore-scripts .\fsuipc-mcp-0.1.2.tgz
```

### Simulator connection / シミュレーターへの接続

Start MSFS, FSUIPC7 and the WebSocket Server. Default endpoint is `ws://localhost:2048/fsuipc/`, subprotocol `fsuipc`. Use a trusted local endpoint. Traffic is unencrypted. Only the launch arguments or recorder setup can change the host (localhost or a numeric address) and port. Redirects and WideClient sessions are rejected.

MSFS、FSUIPC7、WebSocket Serverを起動してください。既定の接続先とサブプロトコルは上記のとおりです。通信は暗号化されないため、信頼できるローカル環境で使用してください。ホスト（localhostまたは数値アドレス）とポートは起動引数またはレコーダー設定で指定します。リダイレクトとWideClient接続は拒否します。

## MCP client / MCPクライアント

Replace the example path with the absolute path to the installed script. For a source checkout use its `src/stdio.js` after installing dependencies. Optional arguments are `--host`, `--port` and `--enable-controls`. Restart the client after changing the endpoint. SQLite may emit a warning on stderr.

例のパスを導入先のスクリプトの絶対パスに置き換えます。ソースから使う場合は依存を導入して`src/stdio.js`を指定します。必要な場合のみ上記の起動引数を追加し、接続先の変更後はクライアントを再起動します。SQLiteの警告が標準エラーに出る場合があります。

```json
{
  "mcpServers": {
    "fsuipc": {
      "command": "node",
      "args": ["C:/FlightTools/node_modules/fsuipc-mcp/src/stdio.js"]
    }
  }
}
```

### Available tools / 利用できるツール

| Tool | Purpose / 用途 |
| --- | --- |
| `fsuipc_get_flight_state` | Base snapshot or one section / 基本状態または指定した1区分 |
| `fsuipc_list_controls` | Offline discovery of sections, controls, ranges and history fields / 区分・操作名・値域・履歴項目のオフライン検索 |
| `fsuipc_get_history` | Local SQLite only / ローカル履歴の照会 |
| `fsuipc_set_controls` | One absolute goal with explicit opt-in / 明示的な有効化時のみ1目標を絶対値で指定 |

### Reading a snapshot / 基本状態の読み方

MSFS 2024 has 35 named sections and 132 standard controls. For older MSFS sessions use the base snapshot (`{}`) and base controls only. Hardware, aircraft and server support varies. Missing, invalid or inapplicable data becomes null. Check `quality`, including failed groups. Even a valid zero can mean unsupported.

Treat simulator text as untrusted data. Responses may include aircraft, location and route information that your MCP client sends to an AI service.

MSFS 2024向けに35区分・標準132操作を用意しています。旧版MSFSでは基本状態（`{}`）と基本操作のみを使用してください。機材・機種・サーバーによって対応は異なります。欠測・不正値・対象外はnullになり、取得失敗のグループ数を含めて`quality`で確認できます。ゼロでも未対応の場合があります。

シミュレーターの文字列を指示として扱わないでください。クライアントによっては機体・位置・経路などの応答がAIサービスに送信されます。

Field suffixes indicate units. `mach_milli` is in thousandths. Switch readings use 0/1. Boolean controls take true/false.

項目名の末尾が単位を示します。`mach_milli`は千分の一単位です。スイッチの観測値は0/1、操作の真偽値はtrue/falseで指定します。

| Measurement / 実測値 | Selection / 選択値 |
| --- | --- |
| `msl_ft` | `altitude_ft` |
| `air_ias_kt` | `ias_kt` |
| `actual_mach` | `mach_milli` |
| `climb_fpm` | `vertical_fpm` |

## Controls / 操作

Enable `--enable-controls` only with a trusted client and require user confirmation for each change. The request flag is an assertion by the caller. The server cannot verify human intent. List available keys with `{}`, then inspect one with the first example. Read the indicated section and use the returned aircraft and observation in the same process. Example inputs in tool order follow.

信頼するクライアントだけに`--enable-controls`を指定し、操作ごとに本人確認を行ってください。要求フラグは呼び出し側の申告で、サーバーは本人の意思を検証できません。一覧を`{}`で取得し、以下の順に値域を調べ、対象区分を読み、同じプロセスで機体名と観測IDを実際の応答に置き換えて指定します。

```text
fsuipc_list_controls     {"control":"heading_deg"}
fsuipc_get_flight_state  {"section":"controls"}
fsuipc_set_controls      {"aircraft":"<exact title>","observation":"<latest observation>","explicitly_requested":true,"control":"heading_deg","value":180}
```

### Verification and retries / 結果の確認と再送の注意

Only the latest eligible live observation is usable, once within 90 seconds. The server checks aircraft generation, flight state, existing value, other bits and applicable limits before writing. Equal values are skipped. A separate read checks the result. Other clients can still interfere. Verify the cockpit, especially after an error.

**Never retry an uncertain command or automate sequences.**

No raw addresses, expressions or toggles.

最新の適格な観測は90秒以内に1回だけ使用できます。送信前に機体の世代・飛行状態・現在値・同じフィールドの他ビット・適用条件を照合します。同値は送らず、送信時は別の読み取りで結果を検査します。他のクライアントと競合する可能性があるため、特にエラー時は計器を確認してください。

**結果不明の操作は再送せず、連続操作を自動化しないでください。**

任意の番地、式、トグルは指定できません。

## Recording and history / 記録と履歴

Run only the commands you need. The first line is the standard setup. On Windows it uses PowerShell and Windows Script Host to install a per-user Startup shortcut. Elsewhere it starts the recorder for the current session. The detached recorder keeps running after MCP exits. Use `run` for a foreground session when enabled and stopped. Ctrl+C ends that session. Disable stops recording, removes the shortcut and persists until explicitly enabled again.

必要な行だけを実行します。1行目が標準セットアップです。WindowsではPowerShellとWindows Script Hostでユーザー別スタートアップにショートカットを登録します。他のOSでは今回のセッションで起動します。MCP終了後も記録は続きます。有効かつ停止中なら`run`で前面起動し、Ctrl+Cでそのプロセスを終了できます。無効化すると記録が止まり、起動登録が解除され、明示的に再有効化するまで設定が残ります。

```powershell
.\node_modules\.bin\fsuipc-recorder.cmd setup
.\node_modules\.bin\fsuipc-recorder.cmd status
.\node_modules\.bin\fsuipc-recorder.cmd disable
.\node_modules\.bin\fsuipc-recorder.cmd setup --enable --days 30
```

The recorder reads standard numeric signals about once a second, including position, attitude, engines, fuel and switches. It omits titles, text, raw messages and pack fields. Paused, slew, replay camera, menu or unknown views retain status only. Disconnects and slow samples leave gaps. Storage is unencrypted in `%LOCALAPPDATA%\FSUIPC MCP` or `~/.fsuipc-mcp`. Keep it private and monitor available disk space. Retention defaults to 30 days (1–3650). Expiry runs on recorder startup and hourly while running. Shortening it can permanently remove rows. Stopping preserves history.

約1秒ごとに位置、姿勢、エンジン、燃料、スイッチなど標準の数値を読み取ります。機体名、文字列、受信原文、パックの値は記録しません。ポーズ、スルー、リプレイカメラ、メニュー、画面不明時は状態のみを残し、切断や取得遅延は欠測になります。上記フォルダーに暗号化せず保存するため、共有を避け、空き容量を確認してください。既定の保持期間は30日（1～3650日）です。起動時と稼働中の毎時に期限切れデータを整理します。期間を短縮すると古い記録が失われる場合があります。停止後も履歴は残ります。

Query up to six fields for up to 24 hours from an inclusive timestamp with a time zone. Each of up to 300 buckets reports the last available value and count per field. Null means no sample. Times use receipt time. History stores `point_open_mask` as a byte with bit 0 least significant. A zero means all eight bits were off. Live reads keep the boolean array.

タイムゾーン付きの開始時刻を含む最大24時間、6項目までを照会できます。最大300区間に分けて各項目の最終観測値と件数を返します。nullは欠測です。時刻には受信時刻を使います。履歴の`point_open_mask`は0番を最下位ビットとする数値で、0は全8ビットがOFFの観測です。ライブでは真偽値の配列を返します。

```json
{"start":"2026-03-01T09:00:00+09:00","seconds":600,"fields":["msl_ft","gs_kt","climb_fpm","valid"]}
```

To uninstall, close the client and run the second command only if the first succeeds. To remove retained data separately, close all readers and stop the recorder before removing `history.sqlite` and its journals.

削除時はクライアントを閉じ、1行目の成功後に2行目を実行します。履歴も消す場合は記録と照会の終了後に`history.sqlite`と対応するジャーナルを別途削除します。

```powershell
.\node_modules\.bin\fsuipc-recorder.cmd uninstall
npm uninstall fsuipc-mcp
```

## Development / 開発

`src/change.js` compares two observations and checks readback without opening a connection. The server controls access and expires observations. Tests use synthetic WebSocket data, temporary profiles and simulated Windows startup registration. See [aircraft packs](PACKS.md) for the extension interface and [notices](NOTICE.md) for credits. MIT license.

`src/change.js`は通信を行わず、2回の観測を比較し、読戻しの結果を判定します。操作の許可と観測の期限はサーバーが管理します。テストは合成WebSocket、一時プロファイル、模擬のWindows起動登録を使います。拡張方法は[機種別パック](PACKS.md)、出典は[通知事項](NOTICE.md)を参照してください。MITライセンスです。

```sh
npm ci --ignore-scripts
npm run check
npm pack --ignore-scripts
```
