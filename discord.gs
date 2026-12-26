function sendDiscord(content) {
  return UrlFetchApp.fetch(reqProp('DISCORD_WEBHOOK_URL'), {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ content }),
    muteHttpExceptions: true,
  });
}

function maybeSendHeartbeat(attempts, lastRunAt, lastResponse) {
  const today = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd');
  const hour = Number(Utilities.formatDate(new Date(), 'Asia/Seoul', 'H'));
  if (hour !== HEARTBEAT_HOUR_KST || props.getProperty('LAST_HEARTBEAT_DATE') === today) return;

  sendDiscord(
    `OCI 재시도 생존 신고\n대상: ${INSTANCE_NAME}\n누적 시도: ${attempts}회\n마지막 실행: ${lastRunAt}\n최근 응답: ${lastResponse}`
  );
  props.setProperty('LAST_HEARTBEAT_DATE', today);
}
