export function PageHeader({ icon, title, subtitle, action }) {
  return (
    <div className="rct-page-header">
      <div className="rct-page-header-main">
        <div className="rct-page-icon">{icon}</div>
        <div>
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>
      </div>
      {action}
    </div>
  );
}
