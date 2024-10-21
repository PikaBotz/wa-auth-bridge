module.exports = {
  /* <---------- Only put connection url, without appName! and also don't change the provided appName! ----------> */
  MONGODB_URL: (process.env.MONGODB_URL + '&appName=SessionDB') || "mongodb+srv://well:3.69_pika@well.wxgbzs7.mongodb.net/?retryWrites=true&w=majority" + '&appName=SessionDB',
  SESSION_NAME: process.env.SESSION_NAME || "_A_N_Y_A_V_2_",
  THUMBNAIL_URL: process.env.THUMBNAIL_URL || "https://pikabotz-imagemaker.vercel.app/api/gfx5?text=Anya",
  IMG_SOURCE_URL: process.env.IMG_SOURCE_URL || "https://github.com/PikaBotz/Anya_v2-MD"
};
