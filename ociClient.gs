function ociRequest(method, path, payloadObj) {
  const region = reqProp('OCI_REGION');
  const tenancy = reqProp('OCI_TENANCY_OCID');
  const user = reqProp('OCI_USER_OCID');
  const fingerprint = reqProp('OCI_FINGERPRINT');

  let privateKey = reqProp('OCI_PRIVATE_KEY_PKCS8')
    .replace(/^["']|["']$/g, '')
    .replace(/\\n/g, '\n')
    .replace(/\r/g, '')
    .trim();

  if (!privateKey.includes('BEGIN PRIVATE KEY')) {
    privateKey = `-----BEGIN PRIVATE KEY-----\n${privateKey}\n-----END PRIVATE KEY-----`;
  }

  const host = `iaas.${region}.oraclecloud.com`;
  const url = `https://${host}${path}`;
  const date = new Date().toUTCString();
  const keyId = `${tenancy}/${user}/${fingerprint}`;
  const requestTarget = `${method.toLowerCase()} ${path}`;

  const headers = { date };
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

    sigHeaderNames.push('x-content-sha256', 'content-type', 'content-length');
    signingLines.push(
      `x-content-sha256: ${contentHash}`,
      `content-type: ${contentType}`,
      `content-length: ${contentLength}`
    );

    options.contentType = contentType;
    options.payload = bodyStr;
  }

  const signature = Utilities.base64Encode(
    Utilities.computeRsaSha256Signature(signingLines.join('\n'), privateKey)
  );

  headers['Authorization'] =
    `Signature version="1",headers="${sigHeaderNames.join(' ')}",keyId="${keyId}",algorithm="rsa-sha256",signature="${signature}"`;

  return UrlFetchApp.fetch(url, options);
}
