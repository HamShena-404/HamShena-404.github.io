# Ham_404 プレビューの Cloudflare 構成

操作画面と制作サイトは別オリジンです。両方に Cloudflare Access を適用します。Cloudflare 上のデプロイ対象ブランチは、どちらの Worker も `feature/preview-environment` です。

## Cloudflare 側の設定手順

1. 作成済みの `ham404-preview-control` と `ham404-preview-site` を使います。両 Worker の **Access → All traffic** と Cloudflare アカウントメンバー限定ポリシーは現在の設定を維持します。許可範囲にはアカウントの全メンバーが含まれるため、所有者本人だけに限定する場合はメンバー構成を確認してください。
2. コミットと push の承認後、両 Worker の **Settings → Build** で、GitHub App のアクセスを `HamShena-404/HamShena-404.github.io` に限定して接続します。初回の接続でビルドが始まる可能性があるため、接続を確定する前にビルドルートを `/`、Production branch を `feature/preview-environment`、Non-production branch builds を無効に設定します。この Production branch は Worker 側の設定項目です。
3. 両 Worker に同じ **Build variables** を設定します。値には末尾のスラッシュを含めません。

| ビルド変数 | 値 |
| --- | --- |
| `HAM404_CONTROL_ORIGIN` | `https://ham404-preview-control.renapero-com.workers.dev` |
| `HAM404_SITE_ORIGIN` | `https://ham404-preview-site.renapero-com.workers.dev` |

4. Worker ごとに次のコマンドを設定します。

| Worker | Build command | Deploy command |
| --- | --- | --- |
| 操作画面 | `node preview-environment/cloudflare/build.mjs control` | `npx wrangler@4 deploy --config preview-environment/cloudflare/control.toml` |
| 制作サイト | `node preview-environment/cloudflare/build.mjs site` | `npx wrangler@4 deploy --config preview-environment/cloudflare/site.toml` |

名前を変える場合は、各 Wrangler 設定の `name` と Cloudflare 上の Worker 名を揃えます。プレビュー用の追加 URL は Wrangler 設定で無効にしています。デプロイ後も固定 URL・制作アセットの直リンクに Access がかかることを未認証セッションで確認します。

## 更新と版の確認

制作ブランチへの push で両 Worker が自動ビルドされます。操作画面に表示される SHA は、制作 iframe で読み込まれた HTML と同じレスポンスに Worker が埋め込むスクリプトが報告します。操作画面自身のビルド SHA を制作版として表示することはありません。反映後に画面の「再読み込み」を使えます。SHA が未確認の場合は iPhone Safari で「別タブで開く」から制作サイトにログインし、そのタブで検証を続けるか、操作画面に戻って再読み込みします。別タブでの表示サイズは実際の端末に従います。

最新の `main` を取り込むときは、承認後に制作ブランチへ切り替え、作業ツリーがクリーンであることを確認してから次を実行します。

```sh
git switch feature/preview-environment
git status --short
git fetch origin
git merge --ff-only origin/feature/preview-environment
git merge origin/main
# 差分とローカルプレビューを確認してから
git push origin HEAD:refs/heads/feature/preview-environment
```

競合時は制作ブランチで解決します。操作画面の本番モードは既存の GitHub Pages URL を参照します。Cloudflare へはビルド生成物だけを配信し、`.git`、隠しファイル、未追跡ファイル、プレビュー実装のソースは制作サイトのアセットから除外します。配信対象は許可した拡張子の追跡ファイルです。公開 GitHub リポジトリには未公開素材や認証情報を保存しないでください。

## ローカルでのビルド確認

Node.js と Git が必要です。Cloudflare アカウントへの接続なしでビルドできます。実際の URL が未確定の場合、動作確認用の仮オリジンを使用します。

```sh
export HAM404_CONTROL_ORIGIN=https://ham404-preview-control.example.workers.dev
export HAM404_SITE_ORIGIN=https://ham404-preview-site.example.workers.dev
node preview-environment/cloudflare/build.mjs control
node preview-environment/cloudflare/build.mjs site
npx wrangler@4 deploy --dry-run --config preview-environment/cloudflare/control.toml
npx wrangler@4 deploy --dry-run --config preview-environment/cloudflare/site.toml
```

Access のログイン、Safari の iframe、直リンク拒否、2つの自動デプロイ、SHA の一致確認は Cloudflare 設定後の受け入れテストです。

[Workers Builds の設定](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/) · [Worker 全体の Access 保護](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) · [メールのワンタイム PIN](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/)
