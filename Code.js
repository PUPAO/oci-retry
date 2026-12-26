const INSTANCE_NAME = 'ai-memory-server';
const SHAPE = 'VM.Standard.A1.Flex';
const OCPUS = 2;
const MEMORY_IN_GBS = 12;
const HEARTBEAT_HOUR_KST = 9; // 매일 09시 생존 신고

const props = PropertiesService.getScriptProperties();

function retryCreateInstance() {
  const attempts = Number(props.getProperty('ATTEMPT_COUNT') || '0') + 1;
  props.setProperty('ATTEMPT_COUNT', String(attempts));

  const body = {
    availabilityDomain: reqProp('OCI_AVAILABILITY_DOMAIN'),
    compartmentId: reqProp('OCI_COMPARTMENT_OCID'),
    displayName: INSTANCE_NAME,
    shape: SHAPE,
    shapeConfig: { ocpus: OCPUS, memoryInGBs: MEMORY_IN_GBS },
    createVnicDetails: {
      subnetId: reqProp('OCI_SUBNET_OCID'),
      assignPublicIp: true,
    },
    sourceDetails: {
      sourceType: 'image',
      imageId: reqProp('OCI_IMAGE_OCID'),
    },
    metadata: {
      ssh_authorized_keys: reqProp('OCI_SSH_PUBLIC_KEY'),
    },
  };

  const res = ociRequest('POST', '/20160918/instances', body);
  const code = res.getResponseCode();
  const text = res.getContentText();
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss');

  let summary = `HTTP ${code}`;
  try {
    const json = JSON.parse(text);
    if (json.code || json.message) {
      summary = `HTTP ${code} ${json.code || ''}: ${json.message || ''}`.trim();
    }
  } catch (e) {
    summary = `HTTP ${code}: ${text.slice(0, 120)}`;
  }

  props.setProperty('LAST_RUN_AT', nowStr);
  props.setProperty('LAST_RESPONSE', summary);

  // 성공
  if (code >= 200 && code < 300) {
    sendDiscord(`✅ **OCI 인스턴스 생성 성공**\n대상: ${INSTANCE_NAME}\n누적 시도: ${attempts}회\n시각: ${nowStr}\n트리거를 자동 중지합니다.`);
    removeAllTriggers();
    return;
  }

  // 일시적 용량 부족 / 레이트리밋은 계속 재시도
  if (code === 500 || code === 503 || code === 429) {
    maybeSendHeartbeat(attempts, nowStr, summary);
    return;
  }

  // 그 외 4xx 등 치명적 오류는 트리거 중단
  sendDiscord(`🛑 **OCI 재시도 중단 (치명적 오류)**\n대상: ${INSTANCE_NAME}\n누적 시도: ${attempts}회\n응답: ${summary}\n트리거를 자동 삭제했습니다.`);
  removeAllTriggers();
}

function maybeSendHeartbeat(attempts, lastRunAt, lastResponse) {
  const today = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd');
  const hour = Number(Utilities.formatDate(new Date(), 'Asia/Seoul', 'H'));
  const lastSentDate = props.getProperty('LAST_HEARTBEAT_DATE');

  if (hour === HEARTBEAT_HOUR_KST && lastSentDate !== today) {
    sendDiscord(
      `OCI 재시도 생존 신고\n` +
      `대상: ${INSTANCE_NAME}\n` +
      `누적 시도: ${attempts}회\n` +
      `마지막 실행: ${lastRunAt}\n` +
      `최근 응답: ${lastResponse}`
    );
    props.setProperty('LAST_HEARTBEAT_DATE', today);
  }
}

function ociRequest(method, path, payloadObj) {
  const region = reqProp('OCI_REGION');
  const tenancy = reqProp('OCI_TENANCY_OCID');
  const user = reqProp('OCI_USER_OCID');
  const fingerprint = reqProp('OCI_FINGERPRINT');
  const privateKey = reqProp('OCI_PRIVATE_KEY_PKCS8').replace(/\\n/g, '\n');

  const host = `iaas.${region}.oraclecloud.com`;
  const url = `https://${host}${path}`;
  const date = new Date().toUTCString();
  const keyId = `${tenancy}/${user}/${fingerprint}`;
  const requestTarget = `${method.toLowerCase()} ${path}`;

  const headers = { date, host };
  const sigHeaderNames = ['(request-target)', 'date', 'host'];
  const signingLines = [
    `(request-target): ${requestTarget}`,
    `date: ${date}`,
    `host: ${host}`,
  ];

  const options = {
    method: method.toLowerCase(),
    headers,
    muteHttpExceptions: true,
  };

  if (payloadObj !== undefined && payloadObj !== null) {
    const bodyStr = JSON.stringify(payloadObj);
    const bodyBytes = Utilities.newBlob(bodyStr).getBytes();
    const contentHash = Utilities.base64Encode(
      Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bodyStr, Utilities.Charset.UTF_8)
    );
    const contentType = 'application/json';
    const contentLength = String(bodyBytes.length);

    headers['x-content-sha256'] = contentHash;
    headers['content-type'] = contentType;
    headers['content-length'] = contentLength;

    sigHeaderNames.push('x-content-sha256', 'content-type', 'content-length');
    signingLines.push(
      `x-content-sha256: ${contentHash}`,
      `content-type: ${contentType}`,
      `content-length: ${contentLength}`
    );

    options.contentType = contentType;
    options.payload = bodyStr;
  }

  const signingString = signingLines.join('\n');
  const signatureBytes = Utilities.computeRsaSha256Signature(signingString, privateKey);
  const signature = Utilities.base64Encode(signatureBytes);

  headers['Authorization'] =
    `Signature version="1",headers="${sigHeaderNames.join(' ')}",keyId="${keyId}",algorithm="rsa-sha256",signature="${signature}"`;

  return UrlFetchApp.fetch(url, options);
}

function sendDiscord(content) {
  const webhookUrl = reqProp('DISCORD_WEBHOOK_URL');
  return UrlFetchApp.fetch(webhookUrl, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ content }),
    muteHttpExceptions: true,
  });
}

function reqProp(name) {
  const val = props.getProperty(name);
  if (!val) throw new Error(`Missing Script Property: ${name}`);
  return val;
}

// --- 점검 및 트리거 관리 함수 ---

function testDiscord() {
  const res = sendDiscord(`🔔 [테스트] ${INSTANCE_NAME} 디스코드 웹훅 정상 연결됨`);
  Logger.log(`Discord HTTP ${res.getResponseCode()}`);
}

function testOciAuth() {
  const compartmentId = encodeURIComponent(reqProp('OCI_COMPARTMENT_OCID'));
  const res = ociRequest('GET', `/20160918/instances?compartmentId=${compartmentId}`, null);
  Logger.log(`OCI Auth HTTP ${res.getResponseCode()} | ${res.getContentText().slice(0, 300)}`);
}

function installTrigger() {
  removeAllTriggers();
  ScriptApp.newTrigger('retryCreateInstance')
    .timeBased()
    .everyMinutes(5)
    .create();
  Logger.log('5분 간격 트리거 설치 완료');
}

function removeAllTriggers() {
  ScriptApp.getProjectTriggers().forEach((t) => {
    if (t.getHandlerFunction() === 'retryCreateInstance') {
      ScriptApp.deleteTrigger(t);
    }
  });
}
