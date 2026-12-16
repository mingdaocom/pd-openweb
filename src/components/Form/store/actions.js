import React from 'react';
import { Dialog as MobileDialog } from 'antd-mobile';
import _, { isEmpty } from 'lodash';
import { Modal } from 'ming-ui/antd-components';
import sheetAjax from 'src/api/worksheet';
import { getSubListErrorOfStore } from 'src/pages/worksheet/components/ChildTable/utils';
import { getExpandWidgetIdsMap } from 'src/utils/domain/control/editorLayout';
import { formatSearchConfigs } from 'src/utils/domain/control/filters';
import { controlState } from 'src/utils/domain/control/state';
import { getControlUniqueValue } from 'src/utils/domain/control/value';
import { browserIsMobile } from 'src/utils/platform/browser/device';
import { replaceRulesTranslateInfo } from 'src/utils/services/translation/app';
import { FORM_ERROR_TYPE, FROM } from '../core/config';
import { dealCustomEvent } from '../core/customEvent';
import { checkAllValueAvailable, checkRequired, getRuleErrorInfo } from '../core/formUtils';
import { mergeFormDataWidthSystem } from '../core/formUtils/helper';
import { getRuleUpdateContext } from '../core/formUtils/ruleDependency';
import { replaceStr } from '../core/formUtils/ruleUtils';
import { updateRulesData } from '../core/formUtils/updateRulesData';
import { mergePartialRuleRenderData, reuseRenderData } from '../core/renderDataUtils';
import { getServiceError } from '../core/utils';

const cloneErrorItems = (items = []) => (_.isArray(items) ? items : []).map(item => ({ ...item }));

const removeUniqueErrorItem = (items = [], controlId) =>
  items.filter(item => !(item && item.controlId === controlId && item.errorType === FORM_ERROR_TYPE.UNIQUE));

const scrollToErrorControl = (worksheetId, controlId, getFormContainer) => {
  if (!worksheetId || !controlId || typeof document === 'undefined') return;

  const scroll = () => {
    const formContainer = getFormContainer && getFormContainer();
    const formItemId = `formItem-${worksheetId}-${controlId}`;
    const ele =
      formContainer &&
      Array.from(formContainer.getElementsByClassName('customFormItem')).find(
        item => item.id === formItemId && item.closest('.formContainer') === formContainer,
      );

    if (!ele) return;

    ele.scrollIntoView({ block: 'center', inline: 'nearest' });
    ele.querySelector('.customFormErrorMessage')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const scrollAfterRender = () => {
    if (typeof window !== 'undefined' && _.isFunction(window.requestAnimationFrame)) {
      window.requestAnimationFrame(() => window.requestAnimationFrame(scroll));
      return;
    }

    scroll();
  };

  setTimeout(scrollAfterRender, 350);
};

const showErrorItems = (items = []) => items.map(item => ({ ...item, showError: true }));

export const updateErrorItemsAction = (dispatch, items) => {
  dispatch({
    type: 'SET_ERROR_ITEMS',
    payload: cloneErrorItems(items),
  });
};

export const updateUniqueErrorItemsAction = (dispatch, items) => {
  dispatch({
    type: 'SET_UNIQUE_ERROR_ITEMS',
    payload: cloneErrorItems(items),
  });
};

export const updateRulesLoadingAction = (dispatch, loading) => {
  dispatch({
    type: 'SET_RULES_LOADING',
    payload: loading,
  });
};

export const updateLoadingItemsAction = (dispatch, items) => {
  dispatch({
    type: 'SET_LOADING_ITEMS',
    payload: items,
  });
};

export const updateActiveTabControlIdAction = (dispatch, id) => {
  dispatch({
    type: 'SET_ACTIVE_TAB_CONTROL_ID',
    payload: id,
  });
};

export const updateConfigLockAction = (dispatch, lock) => {
  dispatch({
    type: 'SET_CONFIG_LOCK',
    payload: lock,
  });
};

export const getFilterDataByRuleAction = (
  dispatch,
  {
    props,
    dataFormat,
    getState,
    isInit = false,
    updateChangeStatus = () => {},
    onChangeEnhance = () => {},
    disabledRuleSet = false,
  },
) => {
  const { ignoreHideControl, recordId, from, systemControlData, verifyAllControls } = props;
  const { rules = [], searchConfig = [], renderData = [] } = getState();
  const updateRuleControlIds = dataFormat.getUpdateRuleControlIds();
  const currentRuleControlIds = dataFormat.getCurrentRuleControlIds();
  const ruleDependencyIndex = dataFormat.getRuleDependencyIndex(rules);
  const ruleUpdateContext = getRuleUpdateContext({
    rules,
    updateControlIds: updateRuleControlIds,
    currentRuleControlIds,
    ruleDependencyIndex,
  });
  let lastRuleSetValueChange;
  let compareControlIds;

  let tempRenderData = updateRulesData({
    rules: ruleUpdateContext.rules,
    recordId,
    data: mergeFormDataWidthSystem(dataFormat.getDataSource(), systemControlData),
    from,
    updateControlIds: updateRuleControlIds,
    currentRuleControlIds,
    ruleDependencyIndex,
    disabledRuleSet,
    ignoreHideControl,
    checkRuleValidator: (controlId, errorType, errorMessage, rule) => {
      dataFormat.setErrorControl(controlId, errorType, errorMessage, rule, isInit);
    },
    verifyAllControls,
    searchConfig: searchConfig.filter(item => item.eventType === 2),
    handleChange: (value, cid, item, searchByChange, setComplete) => {
      const valueChanged = item && item.value !== value;

      const completeRuleSetValueAction = () => {
        dataFormat.resetCurrentRuleControlIds();
        setTimeout(() => {
          // 禁止重新设置值
          getFilterDataByRuleAction(dispatch, { props, dataFormat, getState, disabledRuleSet: true });

          const { cid: completeControlId, value: completeValue } = lastRuleSetValueChange || {};
          const newErrorItems = dataFormat.getErrorControls();
          updateErrorItemsAction(
            dispatch,
            newErrorItems.map(item =>
              item.controlId === completeControlId && item.errorType === FORM_ERROR_TYPE.RULE_REQUIRED
                ? Object.assign({}, item, { showError: !!checkRequired({ ...item, value: completeValue }) })
                : item,
            ),
          );

          const ids = dataFormat.getUpdateControlIds();

          if (ids.length && completeControlId) {
            onChangeEnhance(dataFormat.getDataSource(), ids, { controlId: completeControlId });
            updateChangeStatus(true);
          }
        }, 50);
      };

      if (valueChanged) {
        let nextUniqueErrorItems = getState().uniqueErrorItems || [];

        dataFormat.updateDataSource({
          controlId: cid,
          value,
          removeUniqueItem: id => {
            nextUniqueErrorItems = removeUniqueErrorItem(nextUniqueErrorItems, id);
            updateUniqueErrorItemsAction(dispatch, nextUniqueErrorItems);
          },
          searchByChange: searchByChange,
        });

        lastRuleSetValueChange = { cid, value };
      }

      if (setComplete) {
        completeRuleSetValueAction();
      }
    },
  });

  const controlMap = {};
  const sectionControlsMap = {};

  tempRenderData.forEach(item => {
    // controlId 可能重复（自定义动作拼接的主记录字段），保留首个，避免取到隐藏的主记录标签页
    if (!controlMap[item.controlId]) {
      controlMap[item.controlId] = item;
    }

    if (item.sectionId) {
      sectionControlsMap[item.sectionId] = sectionControlsMap[item.sectionId] || [];
      sectionControlsMap[item.sectionId].push(item);
    }
  });

  tempRenderData.forEach(item => {
    // 标签页显示，但标签页内没有显示字段，标签页隐藏
    if (item.type === 52 && controlState(item, from).visible && !item.hidden) {
      const childWidgets = sectionControlsMap[item.controlId] || [];

      if (_.every(childWidgets, c => !(controlState(c, from).visible && !c.hidden))) {
        item.fieldPermission = replaceStr(item.fieldPermission || '111', 0, '0');
      }
    }

    // 标签页字读，所有子集只读
    if (item.sectionId && !controlState(controlMap[item.sectionId], from).editable) {
      item.fieldPermission = replaceStr(item.fieldPermission || '111', 1, '0');
    }
  });

  if (ruleUpdateContext.isPartial) {
    const partialRenderResult = mergePartialRuleRenderData({
      prevRenderData: renderData,
      nextRenderData: tempRenderData,
      affectedControlIds: ruleUpdateContext.affectedControlIds,
      updateControlIds: updateRuleControlIds,
      currentRuleControlIds,
    });
    tempRenderData = partialRenderResult.renderData;
    compareControlIds = partialRenderResult.compareControlIds;
  }

  dispatch({
    type: 'SET_RENDER_DATA',
    payload: reuseRenderData(renderData, tempRenderData, compareControlIds),
  });
};

/**
 * 获取配置（业务规则 || 查询配置）
 */
export const getConfigAction = async (dispatch, { props, getRules, getSearchConfig }) => {
  const { appId, worksheetId, onRulesLoad = () => {} } = props;
  let rules;
  let config;

  // 获取字段显示规则
  if (getRules) {
    rules = await sheetAjax.getControlRules({ worksheetId, type: 1 });
    rules = replaceRulesTranslateInfo(appId, worksheetId, rules);
    onRulesLoad(rules);
    dispatch({
      type: 'SET_RULES',
      payload: rules,
    });
  }

  // 获取查询配置
  if (getSearchConfig) {
    config = await sheetAjax.getQueryBySheetId({ worksheetId });
    dispatch({
      type: 'SET_SEARCH_CONFIG',
      payload: formatSearchConfigs(config),
    });
  }

  dispatch({
    type: 'SET_CONFIG_LOCK',
    payload: true,
  });
};

/**
 * 更新error显示状态
 */
export const updateErrorStateAction = (dispatch, { getState, isShow, controlId }) => {
  const { errorItems, uniqueErrorItems } = getState();

  if (controlId) {
    updateErrorItemsAction(
      dispatch,
      errorItems.map(item => (item.controlId === controlId ? Object.assign({}, item, { showError: false }) : item)),
    );
    updateUniqueErrorItemsAction(
      dispatch,
      uniqueErrorItems.map(item =>
        item.controlId === controlId ? Object.assign({}, item, { showError: false }) : item,
      ),
    );
  } else {
    updateErrorItemsAction(
      dispatch,
      errorItems.map(item => Object.assign({}, item, { showError: isShow })),
    );
    updateUniqueErrorItemsAction(
      dispatch,
      uniqueErrorItems.map(item => Object.assign({}, item, { showError: isShow })),
    );
  }
};

/**
 * 提交错误信息弹层
 */
export const errorDialog = errors => {
  const isMobile = browserIsMobile();

  if (isMobile) {
    MobileDialog.alert({
      content: (
        <div>
          {errors.map(item => (
            <div className="textSecondary mBottom6 WordBreak">{item}</div>
          ))}
        </div>
      ),
      confirmText: _l('取消'),
    });
  } else {
    Modal.confirm({
      className: 'ruleErrorMsgDialog',
      title: <span className="Font17 Red">{_l('错误提示')}</span>,
      styles: { body: { paddingTop: 16 } },
      content: (
        <div>
          {errors.map(item => (
            <div className="textSecondary mBottom6 WordBreak">{item}</div>
          ))}
        </div>
      ),
      cancelButtonProps: {
        style: {
          display: 'none',
        },
      },
    });
  }
};

/**
 * 获取提交数据
 */
export const getSubmitDataAction = (
  dispatch,
  { props, getState, options, dataFormat, getSubmitBegin, getControlRefs, getFormContainer, newErrorDialog },
) => {
  const { from, recordId, ignoreHideControl, systemControlData, tabControlProp = {}, worksheetId } = props;
  const { rules, activeTabControlId, errorItems, uniqueErrorItems } = getState();
  const { silent, ignoreAlert, verifyAllControls, ignoreDialog, noTriggerError } = options || {};
  const updateControlIds = dataFormat.getUpdateControlIds();
  const data = dataFormat.getDataSource();
  const submitBegin = getSubmitBegin();
  // 校验需要系统字段，提交不需要，防止数据被变更
  const ruleList = updateRulesData({
    rules,
    data: mergeFormDataWidthSystem(data, systemControlData),
    recordId,
    checkAllUpdate: true,
    ignoreHideControl,
  });
  // 保存时必走，防止无字段变更判断错误
  const errors =
    updateControlIds.length || !recordId || submitBegin || verifyAllControls
      ? checkAllValueAvailable(rules, ruleList, recordId, from)
      : [];

  // checkAll等校验执行完过滤系统字段
  const list = ruleList.filter(i => !_.find(systemControlData, s => s.controlId === i.controlId));
  const ids = verifyAllControls
    ? list
        .filter(item => controlState(item, from).visible && controlState(item, from).editable && item.type !== 52)
        .map(it => it.controlId)
    : list
        .filter(item => {
          // 标签页隐藏、只读，内部字段报错校验过滤
          const parentControls = _.find(list, t => t.controlId === item.sectionId);

          if (
            parentControls &&
            (!controlState(parentControls, from).visible ||
              parentControls.hidden ||
              !controlState(parentControls, from).editable)
          ) {
            return false;
          }

          return controlState(item, from).visible && controlState(item, from).editable && item.type !== 52;
        })
        .map(it => it.controlId);
  const subListErrorControls = data
    .filter(c => c.type === 34)
    .map(c => ({
      controlId: c.controlId,
      // 工作流审批规则可能会在当前表单数据上改写子表字段必填状态，子表 store 里的 control 可能还是旧配置。
      error: c.store && getSubListErrorOfStore(c.store, c),
    }))
    .filter(c => !isEmpty(c.error));
  const dataFormatErrorItems = dataFormat.getErrorControls ? dataFormat.getErrorControls() : [];
  const currentErrorItems = _.uniqBy(errorItems.concat(dataFormatErrorItems), item =>
    [item.controlId, item.errorType, item.ruleId].filter(_.identity).join('-'),
  );
  const totalErrors = currentErrorItems
    .concat(uniqueErrorItems)
    .concat(subListErrorControls)
    .filter(it => _.includes(ids, it.controlId) && !it.ignoreErrorMessage);
  const errorControls = totalErrors
    .map(t => _.find(data, d => d.controlId === t.controlId))
    .filter(_.identity)
    .sort((a, b) => a.row - b.row);
  const hasError = !!totalErrors.length;
  const hasRuleError = (ignoreDialog ? errors.filter(e => !e.ignoreErrorMessage) : errors).length;

  // 提交时所有错误showError更新为true
  if (!noTriggerError) {
    dataFormatErrorItems.forEach(item => {
      item.showError = true;
    });
    updateErrorItemsAction(dispatch, showErrorItems(currentErrorItems));
    updateUniqueErrorItemsAction(dispatch, showErrorItems(uniqueErrorItems));
  }

  // 标签页内报错，展开标签页
  // 分段内报错，展开分段
  if (hasError) {
    const expandWidgetIdsMap = getExpandWidgetIdsMap(data, from);
    const controlRefs = getControlRefs();

    // 分段
    data.forEach(d => {
      if (d.type === 22) {
        const expandWidgetIds = expandWidgetIdsMap[d.controlId] || [];
        const { handleExpand } = controlRefs[d.controlId] || {};
        const visibleErrors = totalErrors.filter(i => _.includes(expandWidgetIds, i.controlId));

        if (visibleErrors.length > 0 && _.isFunction(handleExpand)) {
          handleExpand(true);
        }
      }
    });

    // 标签页
    // 定位到第一个报错
    const firstErrorItem = _.head(errorControls);

    // 第一个报错所属标签页
    const firstErrorTabControl =
      firstErrorItem && firstErrorItem.sectionId ? _.find(data, d => d.controlId === firstErrorItem.sectionId) : null;

    if (firstErrorTabControl && firstErrorTabControl.controlId !== activeTabControlId) {
      const tempId = firstErrorTabControl.controlId;
      updateActiveTabControlIdAction(dispatch, tempId);
      if (_.isFunction(tabControlProp.handleSectionClick)) {
        tabControlProp.handleSectionClick(tempId);
      }
    }

    if (firstErrorItem && !firstErrorItem.isSubList) {
      scrollToErrorControl(worksheetId, firstErrorItem.controlId, getFormContainer);
    }
  }

  if (hasRuleError && !silent && !ignoreDialog) {
    newErrorDialog(errors, options);
  }

  let error;

  if (hasError) {
    if (!ignoreAlert && !silent) alert(_l('请正确填写记录'), 3);
    error = true;
  } else if ($('.recordInfoForm,.formMain').find('.fileUpdateLoading').length) {
    alert(_l('附件正在上传，请稍后'), 3);
    error = true;
  } else if (hasRuleError) {
    error = true;
  }

  return { data: list, fullData: data, updateControlIds, hasError, hasRuleError, error, ids };
};

/**
 * 表单提交数据
 */
export const submitFormDataAction = (
  dispatch,
  {
    props,
    getState,
    options,
    dataFormat,
    updateSubmitBegin,
    getSubmitBegin,
    getControlRefs,
    getFormContainer,
    newErrorDialog,
  },
) => {
  if (!dataFormat) return;

  const { loadingItems, rules } = getState();
  updateSubmitBegin(true);
  const { onSave, from, entityName = _l('记录') } = props;
  const { data, updateControlIds, error, ids } = getSubmitDataAction(dispatch, {
    props,
    getState,
    options,
    dataFormat,
    getSubmitBegin,
    getControlRefs,
    getFormContainer,
    newErrorDialog,
  });

  if (!error && _.some(Object.values(loadingItems), i => i)) {
    return;
  }

  onSave(error, {
    data,
    updateControlIds,
    isQuickUpdateCheck: options?.isQuickUpdateCheck,
    alertLockError: () => {
      const { ruleItems = [] } = _.find(rules, r => r.type === 2) || {};
      const message = _.get(ruleItems, '0.message');
      alert(_l('%0已锁定，无法保存%1', entityName, message ? `（${message}）` : ''), 3);
    },
    handleRuleError: badData => {
      badData.forEach(itemBadData => {
        const [rowId, ruleId, controlId] = (itemBadData || '').split(':').reverse();
        const control = _.find(data, d => d.controlId === controlId);

        if (control && control.type === 34) {
          const state = control.store && control.store.getState();
          const ruleError = getRuleErrorInfo(_.get(state, 'base.worksheetInfo.rules'), [[ruleId, rowId].join(':')]);
          ruleError.forEach(ruleErrorItem => {
            if (_.get(ruleErrorItem, 'errorInfo.0.errorMessage')) {
              const error = {
                [`${rowId}-${_.get(ruleErrorItem, 'errorInfo.0.controlId')}`]: _.get(
                  ruleErrorItem,
                  'errorInfo.0.errorMessage',
                ),
              };

              if (!isEmpty(error)) {
                dataFormat.callStore(
                  { fnName: 'dispatch', controlId: controlId },
                  {
                    type: 'UPDATE_CELL_ERRORS',
                    value: error,
                  },
                );
              }
            }
          });
        }
      });
      let totalRuleError = getRuleErrorInfo(rules, badData)
        .reduce((total, its) => {
          return total.concat(its.errorInfo);
        }, [])
        .filter(i => _.find(data, d => d.controlId === i.controlId));
      const hideControlErrors = totalRuleError.filter(
        i =>
          !controlState(
            _.find(data, d => d.controlId === i.controlId),
            from,
          ).visible,
      );

      // 后端校验隐藏字段报错
      if (hideControlErrors.length > 0) {
        newErrorDialog(hideControlErrors, options);
      }

      // 过滤掉子表报错、ids：不需校验的字段合集
      totalRuleError = totalRuleError.filter(it => _.includes(ids, it.controlId));
      updateErrorItemsAction(dispatch, totalRuleError);
    },
    // 接口报错
    handleServiceError: badData => {
      const { serviceError, hideControlErrors } = getServiceError(badData, data, from);

      // 后端校验隐藏字段报错
      if (hideControlErrors.length > 0) {
        errorDialog(hideControlErrors);
      }

      updateErrorItemsAction(dispatch, serviceError);
      alert(_l('记录提交失败：有必填字段未填写'), 2);
    },
  });
  updateSubmitBegin(false);
};

/**
 * 组件onChange方法
 * searchByChange: api查询被动赋值引起的工作表查询，文本类按失焦处理
 */
export const handleChangeAction = (
  dispatch,
  {
    props,
    getState,
    dataFormat,
    value,
    cid,
    item,
    updateChangeStatus = () => {},
    onChangeEnhance = () => {},
    searchByChange = true,
  },
) => {
  const { onWidgetChange = () => {}, onManualWidgetChange = () => {} } = props;
  let disabledRuleSet = false;

  if (item.type === 34) {
    disabledRuleSet = _.get(value, 'disabledRuleSet');
  }

  if (searchByChange) {
    // 手动更改表单
    onManualWidgetChange();
  }

  if (!_.get(value, 'rows')) {
    onWidgetChange();
  }

  if (item.value !== value || cid !== item.controlId || _.get(value, 'isFormTable')) {
    if (_.get(value, 'isFormTable')) {
      value = value.value;
    }

    let nextUniqueErrorItems = getState().uniqueErrorItems || [];

    dataFormat.updateDataSource({
      controlId: cid,
      value,
      removeUniqueItem: id => {
        nextUniqueErrorItems = removeUniqueErrorItem(nextUniqueErrorItems, id);
        updateUniqueErrorItemsAction(dispatch, nextUniqueErrorItems);
      },
      searchByChange: searchByChange,
    });

    getFilterDataByRuleAction(dispatch, {
      props,
      dataFormat,
      getState,
      disabledRuleSet,
    });

    const newErrorItems = dataFormat.getErrorControls();
    updateErrorItemsAction(
      dispatch,
      newErrorItems.map(item =>
        item.controlId === cid && item.errorType === FORM_ERROR_TYPE.RULE_REQUIRED
          ? Object.assign({}, item, { showError: !!checkRequired({ ...item, value }) })
          : item,
      ),
    );

    const ids = dataFormat.getUpdateControlIds();

    if (ids.length) {
      onChangeEnhance(dataFormat.getDataSource(), ids, { controlId: cid });
      updateChangeStatus(true);
    }
  }
};

/**
 * 自定义事件
 */
export const triggerCustomEventAction = (
  dispatch,
  { params, props, getState, dataFormat, updateRenderData, handleChange },
) => {
  const { systemControlData = [], handleEventPermission = () => {}, from, tabControlProp = {} } = props;
  const { searchConfig = [], renderData = [] } = getState();
  const replaceData = params.newItem ? [...systemControlData, params.newItem] : systemControlData;

  const customProps = {
    ...params,
    ..._.pick(props, ['from', 'recordId', 'projectId', 'worksheetId', 'appId', 'isRecordLock']),
    isDraft: props.isDraft || from === FROM.DRAFT,
    formData: mergeFormDataWidthSystem(dataFormat.getDataSource(), replaceData), // 合并系统字段和最新变更字段值
    renderData,
    searchConfig: searchConfig.filter(i => i.eventType === 1),
    checkRuleValidator: (controlId, errorType, errorMessage) => {
      dataFormat.setErrorControl(controlId, errorType, errorMessage);
    },
    checkEventComplete: eventLoading => {
      updateLoadingItemsAction(dispatch, { ...eventLoading });
    },
    setErrorItems: () => {},
    setRenderData: () => {
      updateRenderData();
      handleEventPermission();
    },
    handleChange: (value, cid, item, searchByChange) => {
      handleChange(value, cid, item, searchByChange);
    },
    handleActiveTab: id => {
      const curControl = _.find(renderData, r => r.controlId === id);

      if (
        curControl &&
        controlState(curControl, from).visible &&
        !(_.includes([FROM.PUBLIC_ADD, FROM.PUBLIC_EDIT], from) && _.includes([29, 51], curControl.type))
      ) {
        updateActiveTabControlIdAction(dispatch, id);
        if (_.isFunction(tabControlProp.handleSectionClick)) {
          tabControlProp.handleSectionClick(id);
        }
      }
    },
  };
  dealCustomEvent(customProps);
};

/**
 * 验证唯一值
 */
export const checkControlUniqueAction = (dispatch, { props, getState, controlId, controlType, controlValue }) => {
  const { worksheetId, recordId, checkCellUnique, onError = () => {} } = props;

  if (_.isFunction(checkCellUnique)) {
    const { uniqueErrorItems = [] } = getState();
    let nextUniqueErrorItems;

    if (checkCellUnique(controlId, controlValue)) {
      nextUniqueErrorItems = removeUniqueErrorItem(uniqueErrorItems, controlId);
    } else {
      nextUniqueErrorItems = removeUniqueErrorItem(uniqueErrorItems, controlId).concat({
        controlId,
        errorType: FORM_ERROR_TYPE.UNIQUE,
        showError: true,
      });
    }

    updateUniqueErrorItemsAction(dispatch, nextUniqueErrorItems);
    return;
  }

  updateLoadingItemsAction(dispatch, { [controlId]: true });

  sheetAjax
    .checkFieldUnique({
      worksheetId,
      controlId,
      controlType,
      controlValue: getControlUniqueValue(controlValue, controlType),
    })
    .then(res => {
      const { uniqueErrorItems = [] } = getState();
      const isError = !res.isSuccess && res.data && res.data.rowId !== recordId;
      let nextUniqueErrorItems = uniqueErrorItems;

      if (isError) {
        nextUniqueErrorItems = removeUniqueErrorItem(uniqueErrorItems, controlId).concat({
          controlId,
          errorType: FORM_ERROR_TYPE.UNIQUE,
          showError: true,
        });
        onError();
      } else if (res.isSuccess) {
        nextUniqueErrorItems = removeUniqueErrorItem(uniqueErrorItems, controlId);
      }

      updateUniqueErrorItemsAction(dispatch, nextUniqueErrorItems);
      updateLoadingItemsAction(dispatch, { [controlId]: false });
    });
};
