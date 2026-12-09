# Mac版の署名と公証

署名ビルドは、Developer IDで署名し、macOSのウィジェットを含めます。署名の指定が無いビルド（`npm run desktop:make:mac`）はアドホック署名で、ウィジェットを含めません。

## 必要なもの

- Apple Developer Programの「Developer ID Application」証明書（キーチェーンに秘密鍵があること）
- Xcode（ウィジェットのコンパイルと公証に使います）

## 環境変数

署名ID・チームID・公証の認証情報はリポジトリに書きません。

| 変数 | 内容 |
|---|---|
| `RUNMETER_MAC_SIGN_IDENTITY` | 署名IDの名前、またはハッシュ（`security find-identity -v -p codesigning`で確認） |
| `RUNMETER_MAC_TEAM_ID` | 10文字のチームID |
| `RUNMETER_NOTARY_PROFILE` | 公証するときだけ。下の手順で登録したプロファイル名 |

## 署名鍵の使用許可（最初の1回）

最初の署名で、`codesign`が秘密鍵を使ってよいかをmacOSが確認します。ログインパスワードを入力して「常に許可」を選びます。応答するまでビルドは止まったままになります。

## 公証の認証情報の登録（最初の1回、本人が行う）

[App用パスワード](https://account.apple.com/)を作り、次を実行します。Apple IDとパスワードは対話で入力するため、コマンドの履歴に残りません。

```bash
xcrun notarytool store-credentials runmeter-notary
```

## ビルド

```bash
export RUNMETER_MAC_SIGN_IDENTITY="…"
export RUNMETER_MAC_TEAM_ID="…"
export RUNMETER_NOTARY_PROFILE=runmeter-notary   # 公証するときだけ
npm run desktop:make:mac:signed
```

ビルドは`codesign --verify --deep --strict`と、アプリ・ウィジェットの権限を検査します。公証した場合は`spctl -a -vv`と`xcrun stapler validate`も検査します。成果物は`desktop/out/make/zip/darwin/`に出ます。

公証はビルドしたアプリをAppleへ送信します。公開する版だけを公証します。

## 署名の構成

- 本体：hardened runtime、JITとApp Group（`<チームID>.jp.cybereye-tech.runmeter`）の権限
- ウィジェット（`jp.cybereye-tech.runmeter.widget`）：App Sandboxと同じApp Groupの権限だけ
- `Resources/bridge/node`：Node.js公式の署名のまま
