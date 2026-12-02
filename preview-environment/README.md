# Ham_404 Preview

Python 3.12 と Git で動作します。リポジトリを `feature/preview-environment` に切り替えてから起動します。

```sh
python preview-environment/server.py \
  --control-origin http://127.0.0.1:3000 \
  --site-origin http://127.0.0.1:3001
```

操作画面は `http://127.0.0.1:3000/` です。初回はローカルの `feature/preview-environment` のコミットを表示します。GitHub の作業ブランチに push した変更は、操作画面でブランチ名を入力し「最新を取得」を押すと反映されます。スナップショットの SHA とデータは実行中の環境に保持されます。

## Codex Cloud

1. 環境の HTTP Previews にポート **3000**（操作画面）と **3001**（制作サイト）を登録し、両方の所有者限定 HTTPS URL を確認します。
2. 上記のコマンドの各オリジンを対応する HTTPS URL に置き換え、`--bind 0.0.0.0` を追加して起動します。
3. iPhone では環境所有者のアカウントで ChatGPT にサインインし、必要に応じて制作サイト側の URL を Safari の別タブで先に開いて認証します。その後、操作画面の URL を開きます。クリップボードなど iframe 内で制限される操作は「別タブで開く」から確認できます。

両方の URL は Cloud が認証します。Cloud 以外で動かす場合は既定のループバックを使うか、両方のサービスを認証付きのリバースプロキシの背後に置いてください。制作サイト用の所有者限定ポートが利用できない場合は、`--site-origin` を省略すると本番比較用の操作画面だけ起動します。

スナップショットでは、Git の追跡対象に含まれる通常ファイルを配信します。隠しファイル、シンボリックリンク、プレビュー操作画面のディレクトリは除外されます。静的ファイルはコミット SHA を含むパスで配信されるため、サイト内の相対パスが機能します。公開リポジトリへ push した内容は GitHub から閲覧できます。

## Cloudflare Workers への移行

Cloudflare 用の設定手順は [cloudflare/README.md](cloudflare/README.md) を参照してください。既存の Python 版はローカル検証にも使えます。
