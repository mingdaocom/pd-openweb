import React, { lazy, Suspense, useContext } from 'react';
import { ZIndexContext } from 'ming-ui/antd-components';
import functionWrap from 'ming-ui/components/FunctionWrap';
import RecordInfoWrapper from 'worksheet/common/recordInfo/RecordInfoWrapper';

const NewRecord = lazy(() => import('worksheet/common/newRecord'));

function getTopModalZIndex() {
  let topZIndex = 0;

  document.querySelectorAll('.hap-modal-wrap').forEach(modal => {
    if (!modal.getClientRects().length) return;

    const { zIndex, visibility } = window.getComputedStyle(modal);
    const layer = Number(zIndex);

    if (visibility === 'visible' && Number.isFinite(layer)) {
      topZIndex = Math.max(topZIndex, layer);
    }
  });

  return topZIndex;
}

function WorkflowPushRecordModal({ create, topModalZIndex, ...props }) {
  const globalZIndex = useContext(ZIndexContext);
  const parentZIndex = topModalZIndex > (globalZIndex ?? 0) ? topModalZIndex : globalZIndex;

  return (
    <ZIndexContext.Provider value={parentZIndex}>
      {create ? (
        <Suspense fallback={null}>
          <NewRecord {...props} />
        </Suspense>
      ) : (
        <RecordInfoWrapper {...props} />
      )}
    </ZIndexContext.Provider>
  );
}

export function openWorkflowPushRecordModal(props) {
  functionWrap(WorkflowPushRecordModal, {
    ...props,
    closeFnName: props.create ? 'hideNewRecord' : 'hideRecordInfo',
    topModalZIndex: getTopModalZIndex(),
  });
}
