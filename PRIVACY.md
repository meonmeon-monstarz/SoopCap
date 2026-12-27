# SoopCap 개인정보 처리방침 / Privacy Policy

_최종 수정: 2026-12-28_

SoopCap은 **어떤 개인정보도 수집·전송·판매하지 않습니다.**

- 캡처한 영상 프레임은 사용자의 브라우저 안에서만 처리되며, 사용자가 지정한 폴더(또는 Chrome 다운로드 폴더)에만 저장됩니다.
- 파일 이름에 넣을 스트리머 ID·닉네임을 알아내기 위해, 사용자가 보고 있는 SOOP 다시보기/채널 정보를 SOOP 자체 API(api.m.sooplive, chapi.sooplive)에서 조회합니다. 이 외에 외부 서버로 보내는 요청은 없으며 분석·광고·추적 코드도 없습니다.
- **영상 캡처**: 사용자가 단축키나 SoopCap 저장 버튼을 누를 때만, SOOP의 Clip 기능이 쓰는 SOOP API(stbbs.sooplive)와 SOOP 영상 서버에서 해당 방송·VOD의 영상 조각을 받아 브라우저 안에서 MP4로 만듭니다. 이 요청은 SOOP 사이트와 같은 방식으로 사용자의 SOOP 로그인 상태(쿠키)를 사용하며, 로그인 정보는 SoopCap이 읽거나 저장하지 않습니다. 스트리머가 클립을 막아 둔 방송은 받지 않습니다.
- **얼굴 따라가기 (테스트 기능, 기본 꺼짐)**: 켜면 캡처 영역 주변의 화면을 확장 프로그램에 포함된 얼굴 인식 모델(Google MediaPipe)로 사용자의 컴퓨터 안에서만 분석합니다. 화면이나 얼굴 정보는 어디에도 전송·저장되지 않습니다.
- 저장하지 못한 캡처(예: 폴더 권한 없음)는 저장되거나 사용자가 삭제할 때까지 확장 프로그램 전용 IndexedDB(임시 보관함)에만 보관됩니다.
- 설정(단축키, 저장 위치, 파일 이름 템플릿 등)은 `chrome.storage.local`에, 사용자가 고른 저장 폴더의 접근 핸들은 확장 프로그램 전용 IndexedDB에 보관되며 기기 밖으로 나가지 않습니다.
- 파일 이름에 쓰이는 스트리머 ID와 페이지 제목은 현재 열린 SOOP 페이지 주소/제목에서 읽어 파일 이름에만 사용합니다.

SoopCap collects no personal data. Captures are processed locally and written only to the folder you choose. Network requests go only to SOOP: its APIs to look up the streamer ID/nickname for file names, and - when you use video capture - SOOP's Clip API and video servers to fetch the part of the broadcast/VOD you asked for, using your existing SOOP login the same way SOOP's own site does. SoopCap never reads or stores your login. Broadcasts where the streamer disabled clips are not fetched. The optional face-follow feature (off by default) analyses the area around your capture box on your own computer with a face-detection model bundled in the extension (Google MediaPipe); no image or face data is sent or stored. No analytics or tracking. Unsaved captures stay in the extension's local storage until saved or deleted. Settings stay in local extension storage.

SoopCap은 SOOP(주)와 관련이 없는 비공식 도구입니다. / SoopCap is not affiliated with SOOP Co., Ltd.
