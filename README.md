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

匿名の模擬データで使うローカル試作です。従来の「問題に挑戦」は記録なしで動きます。研究用データは同じDBの study_ で始まる5テーブルへ起動時に追加します。既存DBは事前にバックアップしてください。初回は別の APP_DATA_DIR での試行を推奨します。

1. Backend を起動する PowerShell で次を実行し、表示された教員キーを控えます。キーはシェル終了で失われます。再設定しても既存の学習データは残ります。

   ~~~powershell
   $env:STUDY_TEACHER_KEY = [guid]::NewGuid().ToString("N")
   $env:STUDY_TEACHER_KEY
   python -m uvicorn main:app --host 127.0.0.1
   ~~~

2. 通常どおり教材用ルールを設定し、動画を一括推論します。「安全学習」→「教員」でログインし、「教材確認」で枠・理由・解説を確認して承認または除外します。1ページは元イベント20件で、確認済みを除くため空ページもあります。判定は固定です。修正する場合はルールを直して再推論します。承認画像と正解は複製され、アラート全削除後も残ります。
3. 「登録・配信」でクラス名と匿名ID（S01 S02 など）を登録し、学習コード一覧を開きます。異なる画像・理由から1〜3問を選び、課題名・期限を指定して配信します。配信時点の在籍者が対象です。期限後も提出可能です。
4. ログアウトし「生徒」で配布コードを入力します。任意の学習計画を記録して課題を開始します。誤タップも記録します。正しい場所を選ぶと二択が表示され、回答後に解説を表示します。明示的な中断と再開に対応し、画面を閉じた場合も再ログインして続きから解けます。解説後の完了操作で提出します。
5. 誤答は復習できます。同じ危険理由の別の承認済み画像を優先し、なければ同じ画像を使います。復習は元の成績に含めません。理由を誤った場合は前回の解説を表示します。承認時点で別課題の教材も復習用に利用され得るため、評価用の初見画像は別管理してください。
6. 教員の「学習状況」で課題を選び、初回タップ分布、再試行、理由別正答率、期限超過・中断・反復誤答と個人別の支援履歴を確認します。閾値は画面内の仮設定です。誤答だけで意欲や支援の要否を判定しません。別の端末の更新は「再読み込み」で取得します。
7. 「ほかの危険を報告」で生徒が位置と説明を送り、教員が「危険報告」で分類します。KYT候補 ZIP は確認した候補の切り出し画像と reports.json を含みます。座標は表示画像左上を原点に幅・高さで正規化した点です。YOLOの教師矩形ではありません。

### 集計・動作検証

- CSVは全課題の回答試行ごとに1行（未開始者も1行）。完了率は work 単位で重複を除き completed の有無で計算します。review=True は復習です。first_hit と reason_hit は未回答を分母から除外します。choice は0始まりの表示順です。seconds は出題から理由回答までの秒数で、明示した中断時間のみ差し引きます。taps は座標・時刻・正誤、events と notes は課題単位の履歴を JSON で記録します。後者は同じ work の各行に繰り返されます。
- backend で python -m unittest discover -s tests -p test_study.py を実行します。合成画像と35人の模擬クラスで完了25・中断6・未開始4、理由正答20件を照合します。これは動作試験であり、教育効果や実映像での精度評価は含みません。
- 教員キーは研究用教員API、学習コードは各自の研究用課題を保護します。従来の展示管理・画像APIには認証がありません。外部公開や実在生徒の情報の登録は避けてください。DB・CSV・ZIPには画像や自由記述が残ります。隔離した試験環境で管理してください。
