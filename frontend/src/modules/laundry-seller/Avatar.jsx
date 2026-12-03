import { photoUrl } from './api.js'

/** The shop's picture, or its first letter until one is added. */
export default function Avatar({ shop, className = '' }) {
  const classes = `ls-avatar ${className}`
  return shop.photo ? (
    <img className={classes} src={photoUrl(shop.photo)} alt="" />
  ) : (
    <span className={classes}>{shop.name.charAt(0)}</span>
  )
}
