# 川畑水産 テスト用フロントエンド (`kawabata-test-site`) 引き継ぎ書

## 1. 目的と現在の状態・最新バージョン
- **目的**: 本番環境（`kawabatasuisanyaeyama.github.io`）へ影響を与えずに、川畑水産Web受発注・社内管理画面の動作確認を行うための**テスト用フロントエンドサイト**。
- **現在の状態**: **進行中（`shop-project` 最新 `cb3519b` と同期済・テスト検証用）**
- **最新バージョン**: **`v2.6.3`＋`ensureLiff` 修正反映版**（`ef7033c`）

## 2. フォルダ構成と主要ファイルの役割
- `index.html` / `request.html`: テストLIFF対応の顧客向け注文・採集リクエストフォーム
- `picking.html` / `stock.html` / `boat.html` / `collect.html`: スタッフ認証（`ensureLiff` 対応）付き社内管理画面群
- `assets/common.js`: `location.hostname === 'kawabatasuisanyaeyama.github.io'` 以外（本テストサイト含む）で自動的にテスト用GAS URL・テスト用LIFF ID（`2012844578-E76qlb19`）・画面右上の赤い「テスト環境」バッジを有効化
- `sw.js` / `manifest.json`: 洋上PWAキャッシュ設定

## 3. 動かし方（Windows前提・1ステップずつ）
1. 基本開発は本体リポジトリ `C:\Users\81909\Desktop\shop-project`（`katoakira1114-png/-`）で行う。
2. テストサイトへ反映する場合は最新HTML/`assets/common.js`をコピーしてプッシュする:
```powershell
cd C:\Users\81909\Desktop\kawabata-test-site
git status -s
git add <変更ファイル>
git commit -m "sync: update test site from shop-project"
git push origin main
```
3. 公開URL（`https://katoakira1114-png.github.io/kawabata-test/` `（未確認：GitHub Pages有効化状態）`）またはローカルサーバー（`python -m http.server`）で動作検証する。

## 4. 外部サービスとデータの場所
- **GitHub リポジトリ**: `https://github.com/katoakira1114-png/kawabata-test`（注意：現在 **public** 公開リポジトリ）
- **接続先テストGAS**: `https://script.google.com/macros/s/AKfycbwbzj-gJtasO4RsehJTIs7HwPilKQCfbsv2HxgGLW5WmhHvQe8SBpNupIBClCTD6OMO/exec`
- **接続先テストLIFF**: `2012844578-E76qlb19`（Channel ID `2012844578`）
- **接続先テストスプレッドシート**: `1OU_QXfp8g4bhFaTA_AAWJgzdRlJNDvG5WTOy1Q9RK_0`
- **本体リポジトリ**: `https://github.com/katoakira1114-png/-`（詳細仕様・全API・全シート構造はそちらの `HANDOVER.md` §10 を参照）
- **除外した大きなファイル**: なし

## 5. 必要なシークレット
- フロントエンド自体はシークレットを持たない（LIFF ID は公開識別子）。
- バックエンド側シークレットはテストGASプロジェクトのスクリプトプロパティで管理（`LINE_CHANNEL_ACCESS_TOKEN`, `ADMIN_LINE_USER_ID`, `ADMIN_PIN`, `LINE_CHANNEL_ID` 等）。

## 6. 設計上の決定事項とその理由
- 本番の `kawabatasuisanyaeyama/kawabatasuisanyaeyama.github.io` と同一コードベースのまま、`assets/common.js` の `location.hostname` 判定により自動でテスト用バックエンドに向くよう設計されている。

## 7. やりかけの作業・次のタスク・既知のバグ・未確認の点
1. **【優先度1】テスト用LIFF＆テストGASを通した実機注文・スタッフ認証検証**: `assets/common.js` と `無題.js` 間の `verifySession` / `res.user` vs `res.staff` 不整合（詳細は `shop-project/HANDOVER.md` §7 参照）の挙動をテスト環境で確認・修正する。
2. **【優先度2】GitHub Pages 公開状態の再確認**: `katoakira1114-png/kawabata-test` の Pages 設定および公開URLでのLIFFログイン動作は`（未確認）`。

## 8. 会話履歴の中だけで決まっている暗黙のルール・ユーザーの好み
- **テストサイトの公開変更・本番反映は、加藤の明示的な指示があるまで勝手に行わない。**
- **本番リポジトリ（社長アカウント側）には絶対に触れない。**

## 9. このプロジェクトの絶対ルール
1. **本番スプレッドシート・本番GAS・`kawabatasuisanyaeyama.github.io` へ影響する操作をこのフォルダから行わないこと。**
2. **シークレットやトークンをリポジトリに含めないこと。**
