import { Link } from 'react-router-dom'

export function NotFoundPage() {
  return (
    <section>
      <p className="kicker">404</p>
      <h1 className="page-title">这一页，走丢了。</h1>
      <p className="page-sub" style={{ marginTop: 12 }}>
        没有找到这个页面。回到学习首页，继续今天的那几个词。
      </p>
      <Link className="btn btn-primary" to="/" style={{ marginTop: 22 }}>
        回到首页
      </Link>
    </section>
  )
}
