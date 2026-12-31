# Aircraft packs / 機種別パック

The default registry is empty. A pack is trusted source code shipped with a build. Add a module under `src/`, import it in `src/packs.js` and include it in the exported `packs` array. Run the tests and rebuild with `npm pack`. There is no runtime path, URL or offset argument in the MCP interface.

既定の登録は空です。パックはビルドに含める信頼済みコードです。`src/`にモジュールを追加し、`src/packs.js`で読み込んで公開配列`packs`に登録します。テスト後に`npm pack`で再構築します。MCP引数からパス、URL、番地を設定することはできません。

The example is synthetic. Use the fake server in `test/pack.test.js` only. Never register these test addresses against a simulator.

以下は架空の例です。`test/pack.test.js`の模擬サーバー専用で、シミュレーターにはこのテスト番地を登録しないでください。

```js
export const demo = {
  id: 'demo',
  matches: (sim, title) => sim === 'MSFS2024' && title === 'SYNTHETIC-TEST',
  canRead: () => true,
  canWrite: values => values['demo.guard'] === 1,
  fields: {
    guard: { address: 1, size: 1 },
    dial: { address: 2, size: 1, write: { minimum: 0, maximum: 3 } }
  }
};
```

Use a unique section ID. Each field is an unsigned 1, 2 or 4 byte integer. The example adds section `demo` and control `demo.dial`. The core checks `matches(simulator, title)` and `canRead(simulator, title)` before declaring pack fields. Both must return true. All fields default to read-only. For a writable field specify the absolute range and implement a synchronous `canWrite(values, qualifiedName, target)` returning true only for permitted settings in both snapshots. Keep all fields plus identity and guards in a single declaration below 1024 bytes for writes. Split larger panels into separate sections. Pack observations cannot authorize standard writes or another pack. The recorder never requests pack fields.

一意の区分IDを指定します。項目は1・2・4バイトの符号なし整数です。例では区分`demo`と操作`demo.dial`が追加されます。専用項目の宣言前に機体適合と読取許可の両方がtrueであることを確認します。各項目は既定で読取専用です。操作には絶対値の範囲と、観測時・再確認時の両方で許可する場合のみtrueを返す同期関数を指定します。操作可能な区分は照合用の項目を含む宣言が1024バイト未満に収まるように分けます。パックの観測で標準操作や別パックの操作はできません。記録処理はパックの項目を取得しません。
