# StudyHub (아이패드용)

수학 문제를 모으고, 필기하며 다시 풀고, PDF로 뽑는 웹 앱입니다. 서버가 없고 모든 자료는 아이패드 안에만 저장됩니다.
이 폴더에는 프로그램만 들어 있으며, 문제 사진이나 필기는 여기에 올라오지 않습니다.

## 웹에 올리기 (한 번만)
1. github.com 에 가입하고 새 저장소(New repository)를 만듭니다. 이름은 `studyhub`, 공개(Public)로 둡니다.
2. 저장소에서 **uploading an existing file**을 누르고, 이 폴더 **안의 모든 파일과 폴더**를 끌어다 놓은 뒤 **Commit changes**를 누릅니다.
   `index.html`이 저장소 첫 화면에 바로 보여야 합니다.
3. **Settings > Pages**에서 Source는 **Deploy from a branch**, Branch는 **main**과 **/(root)**를 고르고 **Save**를 누릅니다.
4. 몇 분 뒤 `https://내아이디.github.io/studyhub/` 로 열립니다.

## 아이패드에 설치
1. **Safari**로 위 주소를 열고 공유 버튼에서 **홈 화면에 추가**를 누릅니다.
2. 문제를 넣기 전에 **홈 화면 아이콘으로** 여세요. Safari 탭과 홈 화면 앱은 자료를 따로 보관합니다.
3. 한 번 연 뒤에는 인터넷 없이도 됩니다.

iPadOS 17 이상을 권합니다. 그보다 낮으면 저장 공간이 1GB로 제한될 수 있습니다.

## 백업
[백업과 설정] > [백업하기] > 공유 메뉴의 [파일에 저장] > iCloud Drive.
사진은 지난 백업 뒤에 넣은 것만 담으므로 **백업 파일을 지우지 말고 모두 보관**하세요. 되살릴 때는 전부 한꺼번에 고릅니다.
홈 화면에서 앱을 지우면 자료도 지워집니다. 지우기 전에 꼭 백업하세요.

## 새 버전으로 바꾸기
같은 저장소에 새 파일을 다시 끌어다 놓고 Commit 하면 됩니다. 앱을 열면 "새 버전이 준비됐습니다"가 나오고 자료는 그대로입니다.

## 구조
`js/store.js` 자료 창구, `js/study.js` 복습 규칙, `js/pairing.js` 짝짓기, `js/image.js` 사진 처리, `js/ink.js`와 `js/solve.js` 필기,
`js/pdfmake.js` PDF 만들기, `js/pdfread.js` PDF 넣기, `js/backup.js` 백업, `sw.js` 오프라인.
파일을 직접 고쳤다면 `sw.js`의 `CACHE` 이름을 바꿔야 아이패드가 새 버전을 받습니다.

글꼴: Pretendard, 고운바탕 (OFL 1.1). PDF 읽기: PDF.js (Apache 2.0). 라이선스 파일이 함께 들어 있습니다.
