import React from "react";
import { PRIVACY_ACCOUNTING_NOTICE } from "../../assurance.js";

export default function DataProviderBudget(): React.ReactElement {
  return (
    <div>
      <div className="page-header">
        <div className="page-header__eyebrow">Data Provider</div>
        <h1 className="page-header__title">Privacy accounting</h1>
        <p className="page-header__sub">{PRIVACY_ACCOUNTING_NOTICE}</p>
      </div>
    </div>
  );
}
