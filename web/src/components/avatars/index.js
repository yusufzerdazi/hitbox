import React from 'react';
import styles from './styles.module.css';
import xmlToJSON from 'xmltojson';
import Utils from '../../utils';

class Avatars extends React.Component {
  constructor(props){
    super(props);
    this.state = {blobs: null, failed: false};
  }

  componentDidMount(){
    this.mounted = true;
    fetch("https://hitbox.blob.core.windows.net/options?restype=container&comp=list", { mode: "cors" })
      .then(response => response.text())
      .then(xml => {
        var json = xmlToJSON.parseString(xml);
        var blobs = json.EnumerationResults[0].Blobs[0].Blob.map(blob => ({
          url: blob.Url[0]._text,
          title: Utils.getFilename(blob.Url[0]._text)
        }));
        if(this.mounted) this.setState({blobs});
      })
      .catch(() => {
        if(this.mounted) this.setState({failed: true});
      });
  }

  componentWillUnmount(){
    this.mounted = false;
  }

  render() {
    if(this.state.failed) return <p className={styles.message}>Avatars couldn't be loaded.</p>;
    if(!this.state.blobs) return <div className={styles.message}><div className="hb-spinner" /></div>;
    return (
      <div className={styles.avatars}>
        {this.state.blobs.map((blob, i) => (
          <button key={blob.url} type="button" className={`hb-button ${styles.avatar}`} onClick={() => this.props.onChange(blob.url)}>
            <img alt={`Avatar ${i + 1}`} src={blob.url} />
          </button>
        ))}
      </div>
    );
  }
}

export default Avatars;
