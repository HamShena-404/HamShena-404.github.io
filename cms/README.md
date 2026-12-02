# Ham_404 CMS

この Worker は既存の制作 Worker と独立しています。GitHub Pages の公開元は現行の `main /` のままです。既存の管理画面と公開データは移行期間中も残ります。

## 操作

1. 各種別を開き「本番の登録データを読み込む」を実行します。既存 ID は上書きされません。以前の JSON/TXT も新規 ID の下書きとして取り込めます。
2. 編集して「下書きを保存」を押します。この操作は D1 だけに書き込みます。画像アップロードは非公開 R2 に保存されます。画像を選んだあと本文も保存してください。差し替えは単一画像欄から選び直し、複数画像欄では追加した画像と旧 URL を編集して保存します。
3. 「制作反映の差分」で、ファイル・対象レコード・順番・画像を確認して実行します。ここから先は現在の公開 GitHub リポジトリに記録されます。「実行結果を確認」でコミットと両 Worker の成否を確認し、既存のレスポンシブプレビューを開きます。削除と並べ替えもレコードの版として保存し、それぞれ確認して反映します。
4. 本番公開が許可された環境では、確認した版の「本番公開の差分」を開きます。本番には最新の `main` に対する1件分の変更だけを適用します。制作版の SHA がその時点のブランチ先端と一致し、両プレビュービルドが成功している場合だけ実行できます。他の変更が先に入った場合は、対象版を制作側で再確認してください。本番では Pages の成功と公開データの一致を確認するまで「公開済み」にしません。
5. 版履歴からの復元は新しい下書きとして保存されます。制作・本番のコミットは別の操作です。
6. コミット後に応答が途切れた場合は「実行結果を確認」を使います。コミットの識別子と親 SHA が一致する履歴を探すため、書き込みの再送は不要です。結果不明が続く場合は GitHub の履歴と Workers Builds を確認してください。競合した場合は最新版を読み直して差分を作り直します。

iPhone は写真ライブラリから JPEG、PNG、WebP を選択できます。4 MiB 超や HEIC は、Safari がデコードできる場合にブラウザで縮小・変換します。変換できない場合は対応形式で保存し直してください。CMS の画像入力は1ファイル4 MiBまでで、1回の反映で追加できる画像の合計は8 MiBまでです。画像は GitHub への反映前に R2 内のハッシュと照合します。既存画像と登録データの公開パスは維持します。

## 所有者の設定手順

以下は承認後に行います。認証情報はローカルの安全な場所と Cloudflare の秘密設定で管理します。

1. **テスト用の隔離構成**を先に作成します。実運用と別の GitHub リポジトリ・Worker・D1・R2 を用意し、サンプルデータだけを入れます。検証リポジトリで GitHub Pages を `main /` に設定し、従来と同じブランチ公開方式を再現します。Cloudflare の2つの検証用プレビューも `feature/preview-environment` のみに接続します。検証リポジトリはアプリのインストール先として明示的に指定します。
2. **Cloudflare D1 と R2** を用意します。D1 は `DB`、R2 は `MEDIA` として接続します。R2 の公開 URL とカスタムドメインは有効にしません。実際の D1 ID で `cms/wrangler.toml` のプレースホルダーを置き換え、`npx wrangler d1 migrations apply ham404-cms --config cms/wrangler.toml --remote` を実行します。検証系では検証用の名前と別の設定ファイルを使います。R2 の利用条件や料金が提示されたら、承認を取ってから確定します。
3. **Cloudflare Access** で CMS Worker の全通信を保護し、このアプリの Allow ポリシーに所有者本人のメールアドレスだけを登録します。既存の2 Worker の Access は変更しません。CMS 専用の発行元、audience、固定 HTTPS URL を確認します。
4. **GitHub App** を対象リポジトリにだけインストールします。Webhook は必須ではありません。Repository permissions は Contents の Read and write、Checks と Actions の Read-only。App ID と Installation ID を確認し、GitHub の設定画面で秘密鍵を生成します。Cloudflare へ登録する前に、必要なら信頼できるローカル端末で PEM を PKCS#8 に変換します。`openssl pkcs8 -topk8 -nocrypt -in app-key.pem -out app-key.pkcs8.pem`。鍵は公開ディレクトリの外に保存します。
5. **Worker の実行時設定**に下表を登録します。秘密値は Cloudflare Dashboard の Workers & Pages → CMS → Settings → Variables and Secrets から型 `Secret` として登録します。端末で `wrangler secret put NAME --config cms/wrangler.toml` を使う場合は対話入力します。
6. **デプロイ**は `node cms/build.mjs` のあと `npx wrangler deploy --config cms/wrangler.toml` を実行します。Git 連携を使う場合は両コマンドを Build と Deploy に割り当て、制作ブランチのみを選びます。Access のアプリ保護と未認証拒否を確認してから登録データを移行します。

| 名前 | 設定 |
| --- | --- |
| `CMS_ORIGIN` | CMS のオリジン。末尾スラッシュなし |
| `ACCESS_ISSUER` | 例 `https://renapero-com.cloudflareaccess.com` |
| `ACCESS_AUD` | CMS 専用 Access アプリの Application Audience |
| `OWNER_EMAIL` | 所有者1人のメールアドレス。ダッシュボードで設定 |
| `CSRF_KEY` | Secret。十分な乱数で生成した32文字以上 |
| `GITHUB_APP_ID` / `GITHUB_INSTALLATION_ID` | 対象の App とインストールの ID |
| `GITHUB_APP_PRIVATE_KEY` | Secret。PKCS#8 の PEM 本文 |
| `PREVIEW_URL` | 操作画面の HTTPS URL |
| `PRODUCTION_SITE` | Pages の HTTPS オリジン。末尾スラッシュなし |
| `ENABLE_PRODUCTION` | 実運用の初期値は `false` |
| `ENABLE_SANDBOX` | 別リポジトリの検証環境でのみ `true` |
| `PREVIEW_CONTROL_CHECK` / `PREVIEW_SITE_CHECK` | 検証 Worker の GitHub チェック名。現行 Worker を使う場合は省略可能 |

## 受け入れ確認

検証用 GitHub App で制作ブランチへコミットし、2つの Workers Builds が起動して対象 SHA が表示されることを確認します。その版の1件だけを検証リポジトリの `main` に反映し、GitHub Pages が起動し、公開された JSON がコミットと一致することを確認します。GitHub App の書き込みで Pages が起動しない場合は本番書き込みを無効のまま維持し、検証環境の権限と Pages の公開トリガーを調査します。実運用リポジトリの `main` をテストに使いません。

iPhone Safari では Cloudflare Access のログイン、検索、編集、写真選択、プレビューへの移動、復元、書き込み途中の回線切断からの復帰を確認します。

[Cloudflare Access の保護](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) · [GitHub App の認証](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app) · [Worker Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)


## ローカル統合テスト

リポジトリのルートで実行します。テストツールのインストール先はリポジトリ外です。外部 API はすべてフィクスチャに置き換わり、テストは実運用の GitHub や Cloudflare リソースに書き込みません。

```sh
npm install --prefix /tmp/ham-cms-test-tools miniflare@3
node cms/build.mjs
HAM_TEST_MODULE=/tmp/ham-cms-test-tools/package.json node cms/tests/integration.mjs
```

UI も確認する場合は Playwright のモジュールパスを `HAM_PLAYWRIGHT` に設定します。`HAM_CHROMIUM` で Chromium の実行パスを指定できます。

## PROMPT のデータ形式

既存の `prompt` は POSITIVE PROMPT、`image` は GENERATION SAMPLES としてそのまま使用します。取得済みの旧投稿にサービスを推定して割り当てる処理はありません。既存の `id`、カテゴリー、タグ、画像参照、配列順も維持します。

追加の任意キーは以下のとおりです。

| キー | 内容 |
| --- | --- |
| `service` | `zeta`、`pixai`、`nai`。省略または空文字は未設定 |
| `negativePrompt` | NEGATIVE PROMPT。NAI では UC と表示 |
| `characterPrompts` | 順序付きの `{name, prompt}` 配列。NAI の詳細で表示。サービスを切り替えても保存済みの内容は保持 |
| `generationNotes` | 生成設定・補足情報の自由記述 |
| `generationSettingsImages` | 順序付きの `{image, caption}` 配列。生成サンプルとは別欄に表示 |

D1 の `revisions.payload` は JSON ペイロードのため、スキーマ変更や一括更新は不要です。読み込み、下書き、取り込み、履歴復元、制作反映、選択公開で同じ形式を使用します。設定画像の R2 キーも制作反映時に公開用参照へ変換します。旧 PROMPT 管理画面は既存レコードを展開してから既知の項目だけを更新するため、同じ新仕様データを読み込んで編集すれば追加キーも保持されます。古い時点のエクスポートを丸ごと手動で上書きすると、そのファイルに含まれない更新は失われます。
