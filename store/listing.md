# Chrome Web Store / Edge Add-ons 제출 자료

## 이름
SoopCap: SOOP 움짤 캡처 (비공식)

## 요약 (132자 이하)
SOOP 라이브·다시보기·클립에서 지정한 영역을 플레이어 UI 없이 움짤(WebP/GIF/MP4)로 저장합니다. 비공식 도구.

## 상세 설명
단축키(기본 Scroll Lock)를 누르고 드래그하면 그 영역만 바로 움짤로 녹화됩니다.

• 플레이어 UI 완전 제외 — 화면이 아니라 영상 소스에서 직접 프레임을 읽기 때문에 마우스를 올렸을 때 나오는 상·하단 그라데이션, 클립 편집 화면의 하단 그라데이션, 채팅, 커서가 찍히지 않습니다.
• 단축키를 누른 순간부터 녹화 — 영역을 고르는 동안에도 버퍼링하므로 라이브의 짧은 순간도 놓치지 않습니다.
• Shift로 1:1 고정, 클릭 한 번으로 영상 전체 캡처
• 아카콘 모드 — 1:1 고정, 200×200 GIF로 저장 (10MB가 넘으면 자동으로 줄임)
• 원본 해상도(최대 1080p), 최대 30fps, WebP · GIF · MP4
• 저장 후 자르기, 저장 폴더·파일 이름 템플릿 지정 ({nick}으로 원 스트리머 닉네임 자동 입력, 클립도 원 스트리머 기준)
• 폴더 권한이 없을 때는 임시 보관함에 안전하게 보관

개인정보를 수집하지 않으며 외부로 아무것도 전송하지 않습니다. 소스 코드: https://github.com/meonmeon-monstarz/SoopCap
SOOP(주)와 관련이 없는 비공식 도구입니다.

## 카테고리
도구 (Tools) / 사진 (Photos)

## 단일 목적 (Single purpose)
SOOP 영상 플레이어의 선택한 영역을 애니메이션 이미지(WebP/GIF) 또는 짧은 MP4로 저장합니다.

## 권한 사유 (Permission justification)
| 권한 | 사유 |
|---|---|
| `storage` | 단축키·형식·저장 위치·파일 이름 템플릿 설정 저장 |
| `downloads` | 캡처 결과를 Chrome 다운로드 폴더(하위 폴더)에 저장 |
| `offscreen` | 서비스 워커는 blob URL을 만들 수 없어서, 큰 캡처 파일을 다운로드 폴더에 저장할 때 숨겨진 offscreen 문서에서 blob URL을 만들어 chrome.downloads에 넘기기 위해 사용 (BLOBS 용도만) |
| `declarativeNetRequestWithHostAccess` | 영상 캡처: SOOP의 Clip(10분 다시보기) API는 Clip 편집 창에서 온 요청에만 응답해서, SoopCap이 그 API를 부를 때만 Referer 헤더를 Clip 편집 창 주소로 맞춥니다. 확장 프로그램 자체 요청(탭 밖)과 stbbs.sooplive.com의 두 주소에만 적용되며, 사용자가 보는 페이지의 요청은 바꾸지 않습니다 |
| `scripting` | 확장 프로그램 설치·업데이트 시 이미 열려 있는 SOOP 탭에 콘텐츠 스크립트를 다시 넣어, 새로고침 없이 단축키가 계속 동작하도록 함 |
| 호스트 `*.sooplive.co.kr`, `*.sooplive.com`, `*.afreecatv.com` | 해당 사이트의 `<video>` 요소에서 프레임을 읽고 영역 선택 화면을 표시하기 위한 콘텐츠 스크립트 실행 (다른 사이트에는 접근하지 않음) |
| 원격 코드 | 사용하지 않음 — 모든 코드가 패키지에 포함 (mp4-muxer MIT, Pretendard OFL) |

## 데이터 사용 공개 (Privacy practices 탭)
- 수집하는 사용자 데이터: **없음** (모든 항목 체크 해제)
- 인증 체크: 승인된 용도 외 판매/전송 안 함, 무관한 목적 사용 안 함, 신용 평가 사용 안 함 — 모두 체크
- 개인정보처리방침 URL: https://github.com/meonmeon-monstarz/SoopCap/blob/main/PRIVACY.md

## 스크린샷 (1280×800 또는 640×400, 최소 1장)
1. 영역 선택 화면 (드래그 중, 크기 표시)
2. 녹화 중 컨트롤 + 빨간 테두리
3. "Saved as …webp" 알림
4. 설정 페이지
5. 아카콘 모드 결과 예시
※ 실제 방송 화면을 쓸 경우 스트리머 동의를 받은 장면이나 본인 방송을 사용하세요.

## 아이콘
extension/icons/128.png (SOOP 로고·색 조합을 흉내 내지 않은 자체 아이콘)
