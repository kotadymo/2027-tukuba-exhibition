# 2027 つくば展示（v0.7.0）

FastAPI と React（Vite）/ MUI で動作する、YOLO物体検出・安全教育展示システムです。Insta360 GO Ultra のライブ映像または Backend に登録した MP4 動画を入力し、CUDA GPUまたはCPUで推論します。同一フレームに複数の対象クラスがそろった場合に画面とブラウザ音声で通知し、発報画像と全検出情報を SQLite に保存します。危険理由マスターを共有するルールから危険箇所タップ・危険理由2択のクイズを生成します。

## 必要環境

- Python 3.10 以上
- Node.js 20.19 以上の 20 系、または 22.12 以上
- Ultralytics / PyTorch 環境（CPU推論。NVIDIA GPUを使う場合はCUDA対応PyTorchと対応ドライバー）
- Insta360 GO Ultra のライブ入力には、展示 PC から FFmpeg を実行できる環境とカメラの Wi-Fi 接続
- 動画入力のみを使う場合は FFmpeg が利用可能な OpenCV 環境

依存パッケージは事前にインストールしてください。通常の推論・展示時にインターネット接続は必要ありません。

## 開発起動（Windows PowerShell）

バックエンドを起動します。

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn main:app --reload
```

別のターミナルでフロントエンドを起動します。

```powershell
cd frontend
npm ci
npm run dev
```

通常は http://localhost:5173/ を開きます。Vite の開発サーバーは `/api` と `/ws` を `127.0.0.1:8000` の Backend へ転送します。Backend API と Swagger UI は http://127.0.0.1:8000/docs で確認できます。

## 展示用ビルド

フロントエンドをビルドしてから Backend を起動すると、FastAPI が `frontend/dist/` を配信します。

```powershell
cd frontend
npm ci
npm run build
cd ..\backend
python -m uvicorn main:app --host 0.0.0.0 --port 8000
```

## 操作

1. 「モデル管理」で信頼できる物体検出用 `.pt` を登録し、有効化します。登録時に CPU でモデルを読み込み、detect タスク、クラス一覧、ダミー推論を検証します。有効化時は設定中のデバイスへ再ロードしてダミー推論を行います。
2. ライブ入力では展示 PC を GO Ultra の Wi-Fi に接続し、ダッシュボードで「Insta360 GO Ultra」を選んで接続します。動画入力では MP4 をアップロードします。動画はアップロード直後に選択され、再生ボタンを押すまで推論を開始しません。
3. 「危険理由マスター」で正解理由・誤答理由・解説を登録します。正解理由と誤答理由は異なる文章にしてください。2種類以上のクラスから AND 条件のアラートルールを作成し、教材用の正解対象クラスと危険理由マスターを割り当てます。同じマスターを複数ルールから共有できます。
4. 展示開始時にダッシュボードで「音声を有効化」を押します。音声の ON/OFF、テスト通知、発報履歴も画面から操作できます。履歴の詳細では保存画像と全検出ボックスを確認し、元 JPEG をダウンロードできます。
5. 「問題に挑戦」を開くと、有効な教材から問題をランダムに選び、出題順もランダムにして最大3問を作成します。同じ危険理由IDはルールが異なっても1セットに1問だけで、理由が3種類未満なら利用できる理由数だけ出題します。問題セットは開始後に固定されます。正解の危険箇所を画像上でタップするとマスターの正解・誤答の2択が表示され、回答後は正しい理由と解説を確認できます。
6. 「一括推論」を開き、登録済みMP4を複数選択して開始します。選択した順に全フレームを推論し、既存ルールで危険判定したフレームは通常のアラート履歴・教材へ保存します。

### 一括推論ジョブ

- 通常の動画再生はリアルタイム速度に合わせ、処理待ちフレームを間引く場合があります。一括推論は再生速度に合わせず、動画を先頭から末尾まで原則全フレーム処理します。動画全体をメモリへ読み込まず、動画を1本ずつ順番に処理します。
- ジョブ開始時に選択動画、アクティブモデル、Confidence、IoU、`imgsz`、要求／実効デバイス、アラートルール、危険理由マスターの教材文をスナップショットします。開始後に設定やルールを変更しても、実行中ジョブの判定条件は変わりません。
- 進捗欄で現在の動画、処理済みフレーム、発報件数、動画別の成功／失敗を確認できます。総フレーム数を取得できない動画は、推測の進捗率を表示しません。
- 実行中ジョブを選び「ジョブをキャンセル」を押すと、現在処理中のフレームが終わった時点で停止します。すでに保存されたアラートと教材は残り、引き続き利用できます。
- 一括推論の発報は、元JPEG、フレーム内の全検出（クラスID・名前・Confidence・Bounding Box）、モデル・ルール・危険理由スナップショット、正解対象BBox、切り出し範囲、動画ID・動画内時刻とともにSQLiteへ保存されます。同一フレームの複数ルール発報では元JPEGを共有します。ジョブ結果からジョブ単位の履歴を開けます。
- 一括推論中も画面遷移と教材閲覧はできます。通常のライブ推論／動画再生の開始、Insta360接続、モデル有効化／削除、動画の切り替え／アップロード／削除、デバイス切り替え、アラート履歴の全件削除は完了まで行えません。Frontendで操作を無効化し、BackendもHTTP 409で競合を拒否します。
- ジョブはSQLiteに保存されます。Backend停止時に実行中／待機中だったジョブは次回起動時に「中断」と表示され、自動再開しません。再実行する場合は新しいジョブを作成してください。
- ジョブは通常の推論設定画面で選択中の `Auto`／`CUDA`／`CPU` とアクティブモデルを使用します。Autoの実効デバイス、CUDA固定時の制約は通常推論と同じです。実行中はモデル・デバイスを切り替えられません。

Frontend は元動画を直接再生しません。Backend がデコード・推論したフレームと、そのフレームの検出情報を WebSocket で一緒に送信するため、映像と Bounding Box が同期します。

教材の切り出し画像は SQLite に追加保存せず、発報時の元 JPEG と保存済み切り出し座標から要求時に生成します。クイズの進行・選択は画面内だけで管理し、学習者の回答・得点・進捗は保存しません。

設定画面の推論モードは `Auto`（初期値）、`NVIDIA GPU (CUDA)`、`CPU` から選べます。Auto はCUDAを優先し、CUDAの初期化または推論に失敗した場合は一度だけCPUへ切り替えます。CUDA固定時はGPUが使えない場合にエラーとなり、CPUへ黙って切り替えません。要求モード、実効デバイス、CUDA/GPU情報、フォールバック理由、推論FPS・処理時間は設定画面に表示されます。

### NVIDIA GPU 用 PyTorch

CPUだけを使う場合は追加作業は不要です。CUDAを使う場合はNVIDIAドライバーを用意し、Backend の仮想環境で、使用OS・Python・GPUドライバーに対応するCUDA wheelをインストールしてください。`requirements.txt` をインストールした後に、[PyTorch Start Locally](https://pytorch.org/get-started/locally/)で **Windows / Pip / Python / CUDA** を選び、表示されたコマンドを実行します。コマンドのCUDA wheel版は環境やPyTorchのリリースに合わせて選択してください。

```powershell
cd backend
.\.venv\Scripts\python.exe -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cu132
.\.venv\Scripts\python.exe -c "import torch; print(torch.cuda.is_available(), torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'CUDA unavailable')"
```

上記の `cu132` はコマンド例です。公式インストールセレクターに別のCUDA wheelが表示される場合は、そのコマンドを優先してください。導入後にアプリを再起動し、設定画面でCUDA利用可否とGPU名を確認してください。

ライブ入力は [採用 SDK の README](https://github.com/Daiki-Iijima/insta360-go-ultra-sdk) と[公開プロトコル](https://github.com/Daiki-Iijima/insta360-go-ultra-sdk/blob/main/docs/protocol.md)に基づく TCP/H.265 アダプターで取得し、FFmpeg でデコードします。SDK のソースコードは同梱していません。GO Ultra のファームウェア互換性と Windows 実機での連続動作は、展示前に確認してください。

FFmpeg の実行ファイルは `PATH` に追加するか、`FFMPEG_PATH` に指定してください。GO Ultra の Wi-Fi への接続は OS 側で行います。明示的に切断した後は自動再接続しません。

## 保存先と設定

初期設定では、実行時データをリポジトリ直下の `data/` に保存します。SQLite は `data/app.db`、モデルは `data/models/`、動画は `data/videos/` に保存されます。これらのデータは Git 管理対象外です。

必要に応じて次の環境変数を設定できます。

| 環境変数 | 初期値 | 用途 |
| --- | --- | --- |
| `APP_DATA_DIR` | リポジトリ直下の `data/` | DB・モデル・動画の保存先 |
| `DATABASE_URL` | `APP_DATA_DIR/app.db` | SQLAlchemy 接続 URL |
| `MAX_MODEL_SIZE_BYTES` | 536870912 | `.pt` の最大サイズ（512 MiB） |
| `MAX_VIDEO_SIZE_BYTES` | 1073741824 | MP4 の最大サイズ（1 GiB） |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Backend が許可するブラウザー origin |
| `VITE_API_BASE_URL` | 空（同一 origin） | Frontend から Backend への接続先 |
| `FFMPEG_PATH` | `PATH` から検索 | FFmpeg 実行ファイルのパス |

モデルの `.pt` ファイルは任意コード実行の危険を伴う場合があります。提供元を確認した信頼できるファイルだけを登録してください。複数カメラ、録画、動画の任意シークは対象外です。

アラート画像は初期設定 JPEG Quality 80 で SQLite の BLOB に保存されます。品質は設定画面から変更できます。履歴は自動削除されないため、不要になった場合は履歴画面で全件削除してください。

### v0.7.0 の SQLite 初期化

一括推論機能では、既存のv0.7.0データを維持したまま `batch_jobs` / `batch_job_videos` テーブルと `alert_events.batch_job_id` を起動時に追加します。既存のアラート履歴や画像は削除されません。

危険理由マスター等がないv0.6以前の旧スキーマは自動変換・削除しません。旧スキーマで起動した場合はBackendがエラーを表示します。初期化が必要な場合だけ、Backendを停止し、保存先をバックアップしてからSQLiteファイルを手動で退避してください。

リポジトリ直下の既定保存先での例です。`APP_DATA_DIR` または `DATABASE_URL` を変更している場合は、実際に設定したSQLiteファイルを対象にしてください。

```powershell
# Backend を停止してから、リポジトリ直下で実行
$stamp = Get-Date -Format yyyyMMddHHmmss
Copy-Item .\data\app.db ".\data\app.db.$stamp.bak"
if (Test-Path .\data\app.db-wal) { Copy-Item .\data\app.db-wal ".\data\app.db-wal.$stamp.bak" }
if (Test-Path .\data\app.db-shm) { Copy-Item .\data\app.db-shm ".\data\app.db-shm.$stamp.bak" }
Move-Item .\data\app.db ".\data\app.db.$stamp.old"
if (Test-Path .\data\app.db-wal) { Move-Item .\data\app.db-wal ".\data\app.db-wal.$stamp.old" }
if (Test-Path .\data\app.db-shm) { Move-Item .\data\app.db-shm ".\data\app.db-shm.$stamp.old" }
```

次回起動時に新しいスキーマを作成します。モデル・動画の実ファイルは削除されませんが、DBの登録情報は新しくなるため、画面からモデルと動画を再登録してください。通常の起動ではDBを削除しません。既存v0.7.0 DBの一括推論スキーマ追加にはこの初期化手順は不要です。

## 検証

```powershell
cd backend
python -m unittest discover -s tests
cd ..\frontend
npm run lint
npm run build
```

展示前には使用する `.pt` と GO Ultra を実機で確認し、CPU 負荷と推論 FPS を調整してください。カメラ接続、FFmpeg デコード、30 分以上の連続稼働は展示 PC と実機で別途検証してください。

## 安全学習（研究用モード）

匿名IDで試すローカル試作です。起動時に同じDBに研究用テーブルを追加します。更新前に既存データを退避してください。初回は別の APP_DATA_DIR での試行を推奨します。

### 起動（PowerShell）

従来の main:app でルール設定と動画の一括推論を済ませて停止します。バックエンドの依存関係を導入した環境で、同じデータディレクトリを使い、リポジトリのルートから実行します。

~~~powershell
cd frontend
npm ci
npm run build
cd ../backend
$env:STUDY_TEACHER_KEY = [guid]::NewGuid().ToString("N")
$env:STUDY_TEACHER_KEY
python -m uvicorn study_main:app --host 127.0.0.1
~~~

- [教員画面](http://127.0.0.1:8000/index.html?study=teacher)に表示したキーでログインします。キーを再設定しても学習記録は残ります。
- [生徒画面](http://127.0.0.1:8000/)には各自の学習コードでログインします。共用端末ではコードを保存せず、使用後にログアウトしてください。
- study_main は学習APIとビルド済み画面だけを提供します。従来の展示用サーバーには認証のない管理機能があるため、外部公開や実名の登録は避けてください。

### 教材の準備と配信

1. 「教材確認」で画像・正解枠・理由・解説を確認します。同じ撮影元、セッション、ルール、理由で隣り合う検出が1秒以内なら最大500件をまとめられます。信頼度、次いで枠面積から代表を選び、教員が変更できます。画像の類似度は使いません。
2. 承認時に学習、復習専用、事前評価、事後評価、展示用を指定します。撮影元（動画の保存名またはセッション）単位で用途を固定します。旧版の用途未設定教材は学習扱いです。旧データと再アップロード動画の重複は手動で確認してください。展示用は研究課題の配信対象外です。
3. 「教材・品質」で正解領域を最大12個指定できます。いずれかに入れば正解です。修正は新版として保存し、配信済み課題は元の版を保持します。承認画像は元のアラートを消しても残ります。
4. 「登録・配信」でクラスと匿名ID（S01 S02 など）を登録します。学習コード一覧を開き、各自にコードを配布します。用途をそろえ、画像・危険理由が異なる1〜3問を選び、課題名と期限を指定します。配信時の在籍者が対象で、期限後も提出できます。
5. 生徒は任意で計画を記録し、学習課題では危険箇所を正しく選ぶまで再試行した後、理由二択に答えて解説を確認します。中断、再開、提出後の復習に対応します。復習は同じ理由の未使用の別画像を優先し、承認中の教材を使います。復習は本課題の成績に含めません。
6. 事前・事後評価ではタップは1回で、解答中は正解枠・正誤・解説を示しません。評価問題は復習対象外です。同一クラスへの同じ評価教材の再配信は改版後も制限します。
7. 「ほかの危険を報告」から位置と説明を送れます。「危険報告」で教員が分類し、KYT候補 ZIP に画像と reports.json を出力します。座標は表示画像の左上を原点に正規化した点です。学習用の矩形への変換やモデルの再学習は行いません。

### 記録と検証

- 「学習状況」で未開始、中断、初回タップ、理由別正答率などを確認します。「推移・支援」で課題をまたいだ推移と支援前後の集計を確認できます。支援候補の閾値は仮設定です。前後差から支援の因果効果は判断できません。
- CSVは試行単位で未開始者も含みます。集計 ZIP は attempts、work、materials、notes、plans、tasks、simulation の7種類です。完了率は work.csv の配信件数を分母、completed がある件数を分子にします。箇所・理由の正答率はそれぞれ回答済み分を分母にします。模擬行は simulated で区別します。
- seconds は出題から理由回答までの経過秒数から明示的な中断を除いた値です。画面表示時間と操作時間はブラウザで推定し、操作時に送信します。閉じる直前の未送信分は欠落する場合があります。教材確認時間も放置時間を含み得ます。
- 「模擬・管理」で承認済み学習教材から模擬クラスを生成し、クラス単位で削除できます。個別の学習記録を削除しても、既に出力したファイルには残ります。DB、画像、学習コード、自由記述を含む出力は隔離して保管してください。
- backend で python -m unittest discover -s tests -p test_study.py を実行できます。合成画像と模擬データによる動作試験です。実映像での検出精度や教育効果は未評価です。

### SQLiteのバックアップと復元

研究用テーブル作成後、サーバーを停止して backend で実行します。保存先は新規ファイルに限ります。APP_DATA_DIR を変更した場合はパスを合わせてください。

~~~powershell
python study_backup.py backup ../data/app.db ../data/research-backup.db
python study_backup.py restore ../data/research-backup.db ../data/restored.db
~~~

復元先は自動で切り替わりません。復元後に既存DBを退避し、復元ファイルを app.db として使用します。動画やモデルなどDB外のファイルは別途保管してください。
