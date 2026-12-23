import { z } from "zod";

// 앱 문서에서는 동적 코드 생성을 금지한다. 첫 스키마를 만들기 전에 Zod도 해석 모드로 고정한다.
z.config({ jitless: true });
