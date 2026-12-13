import { Link } from "react-router-dom";

export function NotFoundPage() {
  return (
    <div className="auth-page auth-page-center">
      <section className="auth-panel auth-panel-full">
        <div className="auth-card auth-card-narrow forbidden">
          <div className="forbidden-code">404</div>
          <h1>Sahifa topilmadi</h1>
          <p className="muted">Manzil o‘zgargan yoki sahifa mavjud emas.</p>
          <Link to="/" className="btn btn-primary">
            Bosh sahifaga qaytish
          </Link>
        </div>
      </section>
    </div>
  );
}
