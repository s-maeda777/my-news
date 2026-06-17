# Render へのデプロイ手順（ネットで公開する）

このアプリを Render に載せると、スマホでもどこからでも URL で見られるようになります。
無料枠で始められます。所要 15〜20分。

> 前提：このフォルダはすでに git リポジトリ化＆コミット済みです（こちらで準備済み）。
> あとは「GitHubに上げる → Renderにつなぐ」の2ステップです。

---

## ステップ1：GitHub にコードを上げる

一番かんたんなのは **GitHub Desktop**（GUIアプリ）を使う方法です。

1. GitHub アカウントを作成（無料）: https://github.com/signup
2. GitHub Desktop をインストール: https://desktop.github.com/
3. GitHub Desktop を開き、上部メニュー **File → Add Local Repository** で
   このフォルダ `C:\Users\gorir\news-app` を選ぶ
4. **Publish repository** ボタンを押す
   - 名前は `my-news` などでOK
   - 「Keep this code private」の **チェックは外してもOK**（公開リポジトリでも問題なし）
5. これで GitHub 上にコードがアップされます

---

## ステップ2：Render につないで公開

1. Render アカウントを作成（無料・GitHubでログイン可）: https://render.com/
2. ダッシュボードで **New +** → **Web Service**
3. 先ほどの GitHub リポジトリ（my-news）を選んで **Connect**
4. 設定は自動で読み取られます（`render.yaml` がある場合は特に不要）。
   手動の場合は以下：
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Instance Type**: `Free`
5. **Create Web Service** を押す → 数分でビルド＆公開
6. 発行された URL（例：`https://my-news-xxxx.onrender.com`）がそのまま公開アドレスです

スマホのホーム画面にこの URL を「ホームに追加」すると、アプリのように使えます。

---

## 公開後のメモ

- **無料枠の仕様**：15分アクセスが無いとサーバーが一旦停止し、次に開いた時の初回表示が
  30秒ほど遅くなります（2回目以降は速い）。常時高速にしたい場合は有料プラン（月数ドル）に変更できます。
- **更新の反映**：コードを直して GitHub Desktop で push すると、Render が自動で再デプロイします。
- **もし記事が取得できない場合**：クラウドのIPからだと Google ニュースが一時的に弾くことがあります。
  その場合は取得元の調整（別ソース追加など）で対応できるので、声をかけてください。
- **お気に入り**：今は「その端末のブラウザ内」に保存されます。スマホとPCで共有したい場合は
  ログイン機能の追加（別作業）が必要です。
