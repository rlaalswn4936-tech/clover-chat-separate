# Clover Chat 계정 운영

- 연결된 Supabase 프로젝트에 계정별 대화 저장과 이미지 보관 정책을 적용했다. 브라우저는 공개용 연결 정보만 사용한다. `clover-account` Edge Function에는 Supabase가 주입하는 서비스 권한만 사용하며, 접속 관리 토큰은 실행 환경에 넣지 않는다.
- 대화는 사용자와 미리보기/공개 구분으로 나뉜다. `clover-private`은 원본 업로드(비공개), `clover-artwork`는 제작자가 복사한 공개용 그림이다. 공용 제작자 화면에는 대화 열람 기능이 없다. 테스트는 별도 계정과 미리보기 경로만 쓴다.
- 아이디는 비공개 `clover_private.usernames`에서 고유 사용자 ID와 1:1로 연결한다. 신규 계정의 내부 메일 주소는 수신 가능한 주소가 아니다. 입력받은 복구용 이메일은 비공개 `clover_private.recovery_email`에 따로 보관한다. 비밀번호 확인과 저장은 Supabase Auth가 담당한다.
- 기존 이메일 계정은 기존 인증을 거친 뒤 자기 계정에 아이디를 지정한다. 사용자 ID가 바뀌지 않으므로 방과 이미지 보관 경로도 바뀌지 않는다. 이메일 연결용 로그인은 신규 이메일 가입을 제공하지 않는다.

## 제작자 권한

운영자가 가입이 끝난 계정의 아이디를 별도로 확인한 뒤 비공개 `clover_private.creator_users`에 등록한다. 회원 화면에서 권한을 신청하거나 부여할 수 없고, 이전 공용 비밀번호도 쓸 수 없다. 기존 확인된 제작자 계정이 있었다면 전환 시 같은 사용자 ID를 승계한다. 이 프로젝트에서는 전환 시 확인된 제작자 계정이 0개였으므로 공개 전 운영 계정을 지정한다.

예시(운영자만 Supabase SQL Editor에서 실제 아이디를 정확히 확인한 뒤 실행):

```sql
insert into clover_private.creator_users(user_id)
select user_id from clover_private.usernames where username = 'confirmed_creator_id'
on conflict do nothing
returning user_id;
```

## 공개 전

Google Cloud나 OAuth를 쓰지 않는다. 복구 메일에는 Resend 발송 키 `CLOVER_RESEND_KEY`와 해당 서비스에서 검증된 보내는 주소 `CLOVER_MAIL_FROM`을 `clover-recovery`가 읽는 비밀 설정에 등록한다. 미리보기 주소가 바뀌면 `CLOVER_PREVIEW_ORIGIN`을 갱신한다. 발송을 연결한 뒤 일반 수신함에서 확인과 재설정 링크를 실제로 열어 보고, 운영 계정으로 로그인과 제작자 편집을 확인한 뒤 별도 공개 승인한다.

발송 키나 보내는 주소가 올바른 형식이 아니면 메일을 요청한 화면에서 발송할 수 없다고 안내한다. Resend 시험 수신처를 사용해 발송을 점검한다.

재설정은 기존 세션의 갱신 토큰을 전역 폐기한다. 이미 발급된 접속 토큰은 Supabase 정책에 따라 자체 만료 시각까지 유효할 수 있다. 이전 기록이 있는 사용자는 기존 탭을 닫지 말고, 같은 탭에서 내 계정 → 이 계정으로 가져오기를 누른다.
