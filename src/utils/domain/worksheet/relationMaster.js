import { identity, pickBy } from 'lodash';

/**
 * 关联表格所在的主记录（含其审批 instanceId/workId）。
 * 行内编辑关联记录、打开关联记录（取数、保存及其内部关联表格取数）时带上，供后端按主记录校验权限；
 * 主记录未保存（无 recordId）时不带
 * @param {object} master 关联表格所在记录
 * @param {string} master.recordId 主记录 id
 * @param {string} master.controlId 关联表格字段 id
 * @param {string} master.worksheetId 主记录所在工作表 id
 * @param {string} [master.instanceId] 主记录所在审批流程实例 id
 * @param {string} [master.workId] 主记录所在审批节点 id
 */
export function getRelationMaster({ recordId, controlId, worksheetId, instanceId, workId } = {}) {
  if (!recordId) return undefined;

  return pickBy(
    {
      masterRowId: recordId,
      relationControlId: controlId,
      relationWorksheetId: worksheetId,
      instanceId,
      workId,
    },
    identity,
  );
}
