function retryCreateInstance() {
  const attempts = Number(props.getProperty('ATTEMPT_COUNT') || '0') + 1;
  props.setProperty('ATTEMPT_COUNT', String(attempts));

  const body = {
    availabilityDomain: reqProp('OCI_AVAILABILITY_DOMAIN'),
    compartmentId: reqProp('OCI_COMPARTMENT_OCID'),
    displayName: INSTANCE_NAME,
    shape: SHAPE,
    shapeConfig: { ocpus: OCPUS, memoryInGBs: MEMORY_IN_GBS },
    createVnicDetails: { subnetId: reqProp('OCI_SUBNET_OCID'), assignPublicIp: true },
    sourceDetails: { sourceType: 'image', imageId: reqProp('OCI_IMAGE_OCID') },
    metadata: { ssh_authorized_keys: reqProp('OCI_SSH_PUBLIC_KEY') },
  };

  const res = ociRequest('POST', '/20160918/instances', body);
  const code = res.getResponseCode();
  const text = res.getContentText();
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss');

  let summary = `HTTP ${code}`;
  try {
    const json = JSON.parse(text);
    if (json.code || json.message) summary = `HTTP ${code} ${json.code || ''}: ${json.message || ''}`.trim();
  } catch (e) {
    summary = `HTTP ${code}: ${text.slice(0, 120)}`;
  }

  props.setProperty('LAST_RUN_AT', nowStr);
  props.setProperty('LAST_RESPONSE', summary);

  if (code >= 200 && code < 300) {
    sendDiscord(`✅ **OCI 인스턴스 생성 성공**\n대상: ${INSTANCE_NAME}\n누적 시도: ${attempts}회\n시각: ${nowStr}\n트리거를 자동 중지합니다.`);
    removeAllTriggers();
    return;
  }

  if (code === 500 || code === 503 || code === 429) {
    maybeSendHeartbeat(attempts, nowStr, summary);
    return;
  }

  sendDiscord(`🛑 **OCI 재시도 중단 (치명적 오류)**\n대상: ${INSTANCE_NAME}\n누적 시도: ${attempts}회\n응답: ${summary}\n트리거를 자동 삭제했습니다.`);
  removeAllTriggers();
}

function testDiscord() {
  Logger.log(`Discord HTTP ${sendDiscord(`🔔 [테스트] ${INSTANCE_NAME} 디스코드 웹훅 정상 연결됨`).getResponseCode()}`);
}

function testOciAuth() {
  const id = encodeURIComponent(reqProp('OCI_COMPARTMENT_OCID'));
  const res = ociRequest('GET', `/20160918/instances?compartmentId=${id}`, null);
  Logger.log(`OCI Auth HTTP ${res.getResponseCode()} | ${res.getContentText().slice(0, 300)}`);
}

function installTrigger() {
  removeAllTriggers();
  ScriptApp.newTrigger('retryCreateInstance').timeBased().everyMinutes(5).create();
  Logger.log('5분 간격 트리거 설치 완료');
}

function removeAllTriggers() {
  ScriptApp.getProjectTriggers().forEach((t) => {
    if (t.getHandlerFunction() === 'retryCreateInstance') ScriptApp.deleteTrigger(t);
  });
}
