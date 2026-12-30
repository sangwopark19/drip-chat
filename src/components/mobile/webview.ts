import "./webview-validation";
import { openCommunity } from "./community";
import { openExplore } from "./explore";
import * as room from "./room";
import { openStudio } from "./studio";

// 앱의 문서 수명과 API 권한은 기존 브리지가 관리한다. 화면에는 해당 문서의 요청 함수만 전달된다.
Object.assign(window, { openCommunity, openExplore, areunRoom: room, openStudio });
