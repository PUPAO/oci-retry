const INSTANCE_NAME = 'ai-memory-server';
const SHAPE = 'VM.Standard.A1.Flex';
const OCPUS = 2;
const MEMORY_IN_GBS = 12;
const HEARTBEAT_HOUR_KST = 9;

const props = PropertiesService.getScriptProperties();

function reqProp(name) {
  const val = props.getProperty(name);
  if (!val) throw new Error(`Missing Script Property: ${name}`);
  return val;
}
